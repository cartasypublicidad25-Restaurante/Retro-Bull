/* Retro Bull · Carta Viva — almacén compartido de la DEMO LOCAL
   Pedidos, usuarios (clave con hash SHA-256), turno de caja (base, cierre) e inventario.
   Todo se guarda en localStorage y se sincroniza entre pestañas del MISMO navegador
   (BroadcastChannel + evento storage). No hay servidor ni envío a internet.
   NOTA: la seguridad real (login, roles, contraseñas) requiere backend en producción. */
(function(){
  'use strict';

  var KEY = 'rb_demo_orders_v2';
  var SEQ_KEY = 'rb_demo_seq_v2';
  var SIM_KEY = 'rb_demo_sim_idx_v2';
  var CH = 'rb_demo_channel_v2';
  var USERS_KEY = 'rb_demo_users_v2';
  var SHIFT_KEY = 'rb_demo_shift_v2';
  var CLOSURES_KEY = 'rb_demo_closures_v2';
  var EMAILS_KEY = 'rb_demo_emails_v2';
  var SUBS_KEY = 'rb_demo_subscribers_v2';
  var CATALOG_KEY = 'rb_demo_catalog_v1';
  var SETTINGS_KEY = 'rb_demo_settings_v2';
  var AUDIT_KEY = 'rb_demo_audit_v2';

  var STATUS = {
    nuevo:     { label:'Nuevo',      cls:'nuevo',     rank:0 },
    aceptado:  { label:'Aceptado',   cls:'aceptado',  rank:1 },
    cocina:    { label:'En cocina',  cls:'cocina',    rank:2 },
    listo:     { label:'Listo',      cls:'listo',     rank:3 },
    entregado: { label:'Entregado',  cls:'entregado', rank:4 },
    cancelado: { label:'Cancelado',  cls:'cancelado', rank:5 }
  };

  var ROLE_LABELS = { admin:'Administrador', cajero:'Cajero' };

  // ===== Bitácora de cambios (solo se agrega; no tiene borrado desde la app) =====
  function loadAudit(){
    try{
      var arr = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    }catch(err){ return []; }
  }
  function saveAudit(list){
    try{ localStorage.setItem(AUDIT_KEY, JSON.stringify(list)); }catch(err){}
  }
  function auditAdd(kind, action, detail, by, at){
    var rec = {
      id: 'LOG-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      at: (at && isFinite(new Date(at).getTime())) ? new Date(at).toISOString() : new Date().toISOString(),
      kind: String(kind || 'sistema').slice(0, 30),
      action: String(action || '').slice(0, 80),
      detail: String(detail || '').slice(0, 420),
      by: String(by || 'Sistema').slice(0, 60)
    };
    var list = loadAudit();
    list.unshift(rec);
    if(list.length > 2000) list = list.slice(0, 2000);
    saveAudit(list);
    return rec;
  }
  function listAudit(){ return loadAudit(); }

  // ===== Catálogo de la carta: base editable por el administrador (precios, productos, imágenes, ingredientes) =====
  var GROUP_INFO = {
    smash:    { label:'Hamburguesa Smash',      cat:'Smash Burger', family:'Hamburguesas', hero:true,  theme:'clasica' },
    rellenas: { label:'Hamburguesa Rellena',    cat:'Rellenas',     family:'Hamburguesas', hero:true,  theme:'usa' },
    retro:    { label:'Menú Retro',             cat:'Menú Retro',   family:'Otros',       hero:true,  theme:'papas' },
    extras:   { label:'Para agrandar (extras)', cat:'Extras',       family:'Papas',       hero:false, theme:'papas' },
    sodas:    { label:'Bebida · Sodas',         cat:'Sodas',        family:'Bebidas',     hero:false, theme:'clasica' },
    gaseosas: { label:'Bebida · Gaseosas',      cat:'Gaseosas',     family:'Bebidas',     hero:false, theme:'clasica' }
  };
  var CAT_ORDER = ['Smash Burger','Rellenas','Menú Retro','Extras','Sodas','Gaseosas'];
  var FAMILY_ORDER = ['Hamburguesas','Papas','Bebidas','Otros'];
  var CATALOG_EDITABLE = ['name','price','group','desc','badge','ingredients','img','portion','time','pair'];

  var DEFAULT_CATALOG = [
    { id:'clasica', name:'Smash Clásica', price:22900, group:'smash', cat:'Smash Burger', family:'Hamburguesas', img:'assets/clasica.webp',
      desc:'Carne en smash, queso cheddar, tocineta, mermelada de tocineta, pepinillos y salsa de la casa.',
      ingredients:['Carne en smash','Queso cheddar','Tocineta','Mermelada de tocineta','Pepinillos','Salsa de la casa'],
      badge:'La original', hero:true, obs:true, theme:'clasica', big:'CLÁSICA', title:'SMASH <em>CLÁSICA</em>', short:'Clásica',
      portion:'1 persona', time:'10–15 min', pair:'soda-cherry' },
    { id:'super', name:'Super Smash', price:25900, group:'smash', cat:'Smash Burger', family:'Hamburguesas', img:'assets/super.webp',
      desc:'Doble carne en smash, doble queso cheddar, doble tocineta, mermelada de tocineta, pepinillos y salsa de la casa.',
      ingredients:['Doble carne en smash','Doble queso cheddar','Doble tocineta','Mermelada de tocineta','Pepinillos','Salsa de la casa'],
      badge:'Doble carne', hero:true, obs:true, theme:'super', big:'SUPER', title:'SUPER <em>SMASH</em>', short:'Super',
      portion:'1 persona', time:'10–15 min', pair:'gas-coca350' },
    { id:'oklahoma', name:'Oklahoma', price:23900, group:'smash', cat:'Smash Burger', family:'Hamburguesas', img:'assets/oklahoma.webp',
      desc:'Carne en smash, queso cheddar, tocineta, cebolla, mermelada de tocineta, pepinillos y salsa de la casa.',
      ingredients:['Carne en smash','Queso cheddar','Tocineta','Cebolla','Mermelada de tocineta','Pepinillos','Salsa de la casa'],
      badge:'Con cebolla', hero:true, obs:true, theme:'oklahoma', big:'OKLAHOMA', title:'SMASH <em>OKLAHOMA</em>', short:'Oklahoma',
      portion:'1 persona', time:'10–15 min', pair:'soda-mango' },
    { id:'rel-americana', name:'Rellena Americana', price:23900, group:'rellenas', cat:'Rellenas', family:'Hamburguesas', img:'assets/rellena-americana.webp?v=3',
      desc:'Queso cheddar, tocineta ahumada, mermelada de tocineta, queso crema, pepinillos y salsa de la casa.',
      ingredients:['Carne asada al carbón rellena de queso mozzarella','Queso cheddar','Tocineta ahumada','Mermelada de tocineta','Queso crema','Pepinillos','Salsa de la casa'],
      badge:'Rellena de queso', hero:true, obs:true, theme:'usa', big:'AMERICANA', title:'RELLENA <em>AMERICANA</em>', short:'Americana',
      country:'Estados Unidos', flag:'assets/flag-usa.svg', portion:'1 persona', time:'15–20 min', pair:'gas-coca350' },
    { id:'rel-argentina', name:'Rellena Argentina', price:23900, group:'rellenas', cat:'Rellenas', family:'Hamburguesas', img:'assets/rellena-argentina.webp?v=3',
      desc:'Queso mozzarella, tocineta ahumada, chorizo ahumado, chimichurri y salsa de la casa.',
      ingredients:['Carne asada al carbón rellena de queso mozzarella','Queso mozzarella','Tocineta ahumada','Chorizo ahumado','Chimichurri','Salsa de la casa'],
      badge:'Chorizo ahumado', hero:true, obs:true, theme:'argentina', big:'ARGENTINA', title:'RELLENA <em>ARGENTINA</em>', short:'Argentina',
      country:'Argentina', flag:'assets/flag-argentina.svg', portion:'1 persona', time:'15–20 min', pair:'soda-cereza' },
    { id:'rel-italiana', name:'Rellena Italiana', price:23900, group:'rellenas', cat:'Rellenas', family:'Hamburguesas', img:'assets/rellena-italiana.webp?v=3',
      desc:'Queso mozzarella, tocineta ahumada, finas hierbas, tomate asado, salsa napolitana y salsa de la casa.',
      ingredients:['Carne asada al carbón rellena de queso mozzarella','Queso mozzarella','Tocineta ahumada','Finas hierbas','Tomate asado','Salsa napolitana','Salsa de la casa'],
      badge:'Napolitana', hero:true, obs:true, theme:'italia', big:'ITALIANA', title:'RELLENA <em>ITALIANA</em>', short:'Italiana',
      country:'Italia', flag:'assets/flag-italia.svg', portion:'1 persona', time:'15–20 min', pair:'gas-premio237' },
    { id:'rel-colombiana', name:'Rellena Colombiana', price:23900, group:'rellenas', cat:'Rellenas', family:'Hamburguesas', img:'assets/rellena-colombiana.webp?v=3',
      desc:'Queso cheddar, tocineta ahumada, hogao típico, plátano maduro y salsa de la casa.',
      ingredients:['Carne asada al carbón rellena de queso mozzarella','Queso cheddar','Tocineta ahumada','Hogao típico','Plátano maduro','Salsa de la casa'],
      badge:'Hogao y plátano', hero:true, obs:true, theme:'colombia', big:'COLOMBIANA', title:'RELLENA <em>COLOMBIANA</em>', short:'Colombiana',
      country:'Colombia', flag:'assets/flag-colombia.svg', portion:'1 persona', time:'15–20 min', pair:'soda-mango' },
    { id:'rel-mexicana', name:'Rellena Mexicana', price:23900, group:'rellenas', cat:'Rellenas', family:'Hamburguesas', img:'assets/rellena-mexicana.webp?v=3',
      desc:'Queso cheddar, tocineta ahumada, chile con carne, jalapeños, guacamole, nachos y salsa de la casa.',
      ingredients:['Carne asada al carbón rellena de queso mozzarella','Queso cheddar','Tocineta ahumada','Chile con carne','Jalapeños','Guacamole','Nachos','Salsa de la casa'],
      badge:'Con guacamole', hero:true, obs:true, theme:'mexico', big:'MEXICANA', title:'RELLENA <em>MEXICANA</em>', short:'Mexicana',
      country:'México', flag:'assets/flag-mexico.svg', portion:'1 persona', time:'15–20 min', pair:'gas-agua600' },
    { id:'papas-retro', name:'Papas Retro', price:23900, group:'retro', cat:'Menú Retro', family:'Papas', img:'assets/papas-retro.webp',
      desc:'Papas con salchicha, tocineta picada, carne de hamburguesa, queso mozzarella, queso crema, mermelada de tocineta y salsa de la casa.',
      ingredients:['Papas a la francesa','Salchicha','Tocineta picada','Carne de hamburguesa','Queso mozzarella','Queso crema','Mermelada de tocineta','Salsa de la casa'],
      badge:'Para compartir', hero:true, obs:true, theme:'papas', big:'PAPAS', title:'PAPAS <em>RETRO</em>', short:'Papas',
      portion:'Para compartir', time:'15–20 min', pair:'gas-coca350' },
    { id:'chuzo-retro', name:'Chuzo Retro', price:24900, group:'retro', cat:'Menú Retro', family:'Otros', img:'assets/chuzo.webp',
      desc:'Chuzo de pollo con tocineta, porción de papas y arepa con queso mozzarella.',
      ingredients:['Chuzo de pollo','Tocineta','Porción de papas','Arepa con queso mozzarella'],
      badge:'Chuzo + arepa', hero:true, obs:true, theme:'chuzo', big:'CHUZO', title:'CHUZO <em>RETRO</em>', short:'Chuzo',
      portion:'1 persona', time:'15–20 min', pair:'gas-fuze400' },
    { id:'porcion-papas', name:'Porción de papas', price:5000, group:'extras', cat:'Extras', family:'Papas', img:'assets/porcion-papas.webp',
      desc:'Papas a la francesa doraditas y crujientes. Agrégalas a tu hamburguesa y arma el combo con tu bebida favorita.',
      ingredients:['Papas a la francesa'], badge:'Para agrandar tu pedido', hero:false, obs:false, theme:'papas', big:'PAPAS', title:'PORCIÓN DE <em>PAPAS</em>', short:'Porción de papas',
      portion:'1 persona', time:'Al momento', pair:'' },
    { id:'soda-cherry', name:'Cherry Cola', price:6000, group:'sodas', cat:'Sodas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'soda-mango', name:'Mango Biche', price:6000, group:'sodas', cat:'Sodas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'soda-cereza', name:'Cereza', price:6000, group:'sodas', cat:'Sodas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-coca237', name:'Coca-Cola 237 ml', price:4500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-coca350', name:'Coca-Cola 350 ml', price:5500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-zero', name:'Coca-Cola Zero', price:4500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-quatro237', name:'Quatro 237 ml', price:4500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-premio237', name:'Premio 237 ml', price:4500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-fuze400', name:'Fuze Tea Negro 400 ml', price:5500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-quatro400', name:'Quatro 400 ml', price:5500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-delvalle400', name:'Del Valle Naranja 400 ml', price:5500, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-soda237', name:'Soda sin sabor 237 ml', price:5000, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' },
    { id:'gas-agua600', name:'Agua 600 ml', price:5000, group:'gaseosas', cat:'Gaseosas', family:'Bebidas', img:'', desc:'', ingredients:[], badge:'', hero:false, obs:false, portion:'', time:'', pair:'' }
  ];

  function catClone(v){ return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function catNormText(v, max){ return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 120); }
  function catSlug(s){
    var t = String(s || '').toLowerCase();
    try{ t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }catch(err){}
    t = t.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
    return t || 'producto';
  }
  function catTitleHtml(name){
    var parts = catNormText(name, 40).split(' ').filter(Boolean);
    if(!parts.length) return '';
    if(parts.length === 1) return '<em>' + esc(parts[0].toUpperCase()) + '</em>';
    return esc(parts[0].toUpperCase()) + ' <em>' + esc(parts.slice(1).join(' ').toUpperCase()) + '</em>';
  }
  function catBig(name){
    var parts = catNormText(name, 40).split(' ').filter(Boolean);
    var w = parts.length ? parts[parts.length - 1] : '';
    return w.toUpperCase().slice(0, 14) || 'ANTOJO';
  }
  function catShort(name){
    var parts = catNormText(name, 40).split(' ').filter(Boolean);
    if(!parts.length) return '';
    var generic = { smash:1, super:1, rellena:1, papas:1, chuzo:1, porcion:1, 'porción':1, soda:1 };
    if(parts.length > 1 && generic[parts[0].toLowerCase()]) return (parts[0] + ' ' + parts[1]).slice(0, 18);
    return parts[0].slice(0, 18);
  }
  function catCleanIngredients(list){
    if(!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function(x){
      var s = catNormText(x, 60);
      if(s && out.indexOf(s) < 0) out.push(s);
    });
    return out.slice(0, 30);
  }
  function catDerive(p, regen, resetTheme){
    var g = GROUP_INFO[p.group] || GROUP_INFO.extras;
    p.cat = g.cat;
    p.hero = !!g.hero;
    p.obs = p.hero;
    if(p.group === 'retro') p.family = /papas/i.test(String(p.name || '')) ? 'Papas' : 'Otros';
    else p.family = g.family;
    if(p.hero){
      if(regen || !p.big) p.big = catBig(p.name);
      if(regen || !p.title) p.title = catTitleHtml(p.name);
      if(regen || !p.short) p.short = catShort(p.name);
      if(resetTheme || !p.theme) p.theme = g.theme;
    }
    if(p.group !== 'rellenas'){ delete p.country; delete p.flag; }
    if(!p.img) p.img = '';
    return p;
  }
  function catLoad(){
    try{
      var raw = localStorage.getItem(CATALOG_KEY);
      if(!raw) return { overrides:{}, custom:[] };
      var st = JSON.parse(raw);
      if(!st || typeof st !== 'object') return { overrides:{}, custom:[] };
      var ov = (st.overrides && typeof st.overrides === 'object' && !Array.isArray(st.overrides)) ? st.overrides : {};
      var cu = Array.isArray(st.custom) ? st.custom.filter(function(c){ return c && c.id; }) : [];
      return { overrides: ov, custom: cu };
    }catch(err){ return { overrides:{}, custom:[] }; }
  }
  function catSave(st){
    try{ localStorage.setItem(CATALOG_KEY, JSON.stringify(st)); return { ok:true }; }
    catch(err){ return { ok:false, error:'No se pudo guardar en este navegador (espacio lleno). Prueba con una imagen más liviana o quita productos.' }; }
  }
  function catApplyOverride(base, ov){
    var p = catClone(base);
    if(ov && typeof ov === 'object'){
      CATALOG_EDITABLE.forEach(function(k){ if(ov[k] !== undefined) p[k] = catClone(ov[k]); });
      var regen = ov.name !== undefined || ov.group !== undefined;
      catDerive(p, regen, ov.group !== undefined);
    } else {
      catDerive(p, false, false);
    }
    delete p.custom; delete p.modified;
    return p;
  }
  function catGetAll(){
    var st = catLoad();
    var out = DEFAULT_CATALOG.map(function(d){
      var p = catApplyOverride(d, st.overrides[d.id]);
      p.custom = false;
      p.modified = !!st.overrides[d.id];
      return p;
    });
    st.custom.forEach(function(c){
      var p = catClone(c);
      if(!GROUP_INFO[p.group]) p.group = 'extras';
      p.name = catNormText(p.name, 40);
      p.price = Math.round(Number(p.price) || 0);
      p.ingredients = catCleanIngredients(p.ingredients);
      p.img = String(p.img || '');
      catDerive(p, true, true);
      p.custom = true;
      p.modified = true;
      out.push(p);
    });
    return out;
  }
  function catGetProduct(id){
    var all = catGetAll();
    for(var i = 0; i < all.length; i++){ if(all[i].id === id) return all[i]; }
    return null;
  }
  function catIsDrink(id){
    var p = catGetProduct(id);
    return !!(p && (p.group === 'sodas' || p.group === 'gaseosas'));
  }
  function catValidateInput(data, current, isNew){
    var name = data.name !== undefined ? catNormText(data.name, 40) : (current ? current.name : '');
    if(name.length < 2) return { ok:false, error:'Escribe el nombre del producto (mínimo 2 letras).' };
    var all = catGetAll();
    for(var i = 0; i < all.length; i++){
      if(all[i].name.toLowerCase() === name.toLowerCase() && (!current || all[i].id !== current.id)){
        return { ok:false, error:'Ya existe un producto con ese nombre. Usa otro nombre.' };
      }
    }
    var price = data.price !== undefined ? Math.round(Number(data.price) || 0) : (current ? current.price : 0);
    if(!(price > 0)) return { ok:false, error:'El precio debe ser mayor a 0.' };
    if(price > 50000000) return { ok:false, error:'El precio es demasiado alto. Revisa la cifra.' };
    var group = data.group !== undefined ? String(data.group) : (current ? current.group : 'smash');
    if(!GROUP_INFO[group]) return { ok:false, error:'Elige una categoría válida.' };
    var desc = data.desc !== undefined ? catNormText(data.desc, 300) : (current ? current.desc || '' : '');
    var badge = data.badge !== undefined ? catNormText(data.badge, 40) : (current ? current.badge || '' : '');
    var ingredients = data.ingredients !== undefined ? catCleanIngredients(data.ingredients) : (current ? catCleanIngredients(current.ingredients) : []);
    var img = data.img !== undefined ? String(data.img || '').trim() : (current ? current.img || '' : '');
    if(img){
      if(img.length > 2000000) return { ok:false, error:'La imagen es muy pesada. Sube una foto más liviana.' };
      if(!/^(data:image\/(png|jpe?g|webp);base64,|assets\/)/.test(img)) return { ok:false, error:'La imagen no es válida. Sube una foto en JPG, PNG o WEBP.' };
    }
    var isDrink = group === 'sodas' || group === 'gaseosas';
    if(!isDrink && !img) return { ok:false, error:'Sube una imagen para este producto: se muestra en la carta del cliente.' };
    var portion = data.portion !== undefined ? catNormText(data.portion, 30) : (current ? current.portion || '' : '');
    var time = data.time !== undefined ? catNormText(data.time, 20) : (current ? current.time || '' : '');
    var pair = data.pair !== undefined ? String(data.pair || '') : (current ? current.pair || '' : '');
    if(pair){
      var okPair = false;
      for(var j = 0; j < all.length; j++){ if(all[j].id === pair){ okPair = (all[j].group === 'sodas' || all[j].group === 'gaseosas'); break; } }
      if(!okPair) pair = '';
    }
    if(isDrink){ portion = ''; time = ''; pair = ''; }
    return { ok:true, value:{ name:name, price:price, group:group, desc:desc, badge:badge, ingredients:ingredients, img:img, portion:portion, time:time, pair:pair } };
  }
  function catAdd(data, by){
    var v = catValidateInput(data || {}, null, true);
    if(!v.ok) return v;
    var st = catLoad();
    var existing = catGetAll();
    var id = 'custom-' + catSlug(v.value.name) + '-' + Math.random().toString(36).slice(2, 6);
    var guard = 0;
    while(existing.some(function(p){ return p.id === id; }) && guard++ < 20){
      id = 'custom-' + catSlug(v.value.name) + '-' + Math.random().toString(36).slice(2, 6);
    }
    var p = Object.assign({ id:id, hero:false, obs:false, theme:'clasica', big:'', title:'', short:'' }, v.value);
    p = catDerive(p, true, true);
    st.custom.push(p);
    var saved = catSave(st);
    if(!saved.ok) return saved;
    auditAdd('producto', 'Producto agregado', '"' + p.name + '" · ' + money(p.price) + ' · ' + (GROUP_INFO[p.group] ? GROUP_INFO[p.group].cat : p.group) + ' · ' + p.ingredients.length + ' ingredientes' + (p.img ? ' · con imagen' : ''), by || 'Administrador');
    notifyState();
    return { ok:true, product: catGetProduct(id) };
  }
  function catUpdate(id, patch, by){
    var cur = catGetProduct(id);
    if(!cur) return { ok:false, error:'Producto no encontrado.' };
    var st = catLoad();
    var isCustom = st.custom.some(function(c){ return c.id === id; });
    var input = {};
    CATALOG_EDITABLE.forEach(function(k){
      if(patch && patch[k] !== undefined) input[k] = patch[k];
    });
    var merged = Object.assign({}, cur, input);
    var v = catValidateInput(merged, cur, false);
    if(!v.ok) return v;
    var changed = {};
    CATALOG_EDITABLE.forEach(function(k){
      if(JSON.stringify(v.value[k]) !== JSON.stringify(cur[k])) changed[k] = v.value[k];
    });
    if(!Object.keys(changed).length) return { ok:true, changed:false, product: cur };
    if(isCustom){
      var cp = st.custom.filter(function(c){ return c.id === id; })[0];
      Object.keys(changed).forEach(function(k){ cp[k] = catClone(changed[k]); });
      catDerive(cp, true, true);
    } else {
      var ov = Object.assign({}, st.overrides[id] || {}, changed);
      var def = null;
      for(var i = 0; i < DEFAULT_CATALOG.length; i++){ if(DEFAULT_CATALOG[i].id === id){ def = DEFAULT_CATALOG[i]; break; } }
      if(def){
        CATALOG_EDITABLE.forEach(function(k){
          if(ov[k] !== undefined && JSON.stringify(ov[k]) === JSON.stringify(def[k])) delete ov[k];
        });
      }
      if(Object.keys(ov).length) st.overrides[id] = ov; else delete st.overrides[id];
    }
    var saved = catSave(st);
    if(!saved.ok) return saved;
    var labels = [];
    if(changed.name) labels.push('nombre: "' + cur.name + '" → "' + changed.name + '"');
    if(changed.price) labels.push('precio: ' + money(cur.price) + ' → ' + money(changed.price));
    if(changed.group) labels.push('categoría: ' + (GROUP_INFO[cur.group] ? GROUP_INFO[cur.group].cat : cur.group) + ' → ' + (GROUP_INFO[changed.group] ? GROUP_INFO[changed.group].cat : changed.group));
    if(changed.img) labels.push('imagen actualizada');
    if(changed.ingredients) labels.push('ingredientes actualizados (' + changed.ingredients.length + ')');
    if(changed.desc) labels.push('descripción actualizada');
    if(changed.badge) labels.push('etiqueta actualizada');
    if(changed.portion) labels.push('porción: ' + changed.portion);
    if(changed.time) labels.push('tiempo: ' + changed.time);
    if(changed.pair) labels.push('maridaje actualizado');
    auditAdd('producto', 'Producto modificado', '"' + cur.name + '" · ' + (labels.join('; ') || 'cambios'), by || 'Administrador');
    notifyState();
    return { ok:true, changed:true, product: catGetProduct(id) };
  }
  function catRemove(id, by){
    var st = catLoad();
    var before = st.custom.length;
    var doomed = st.custom.filter(function(c){ return c.id === id; })[0];
    st.custom = st.custom.filter(function(c){ return c.id !== id; });
    if(st.custom.length === before) return { ok:false, error:'Solo puedes eliminar los productos que agregaste tú. Los originales se restauran.' };
    var saved = catSave(st);
    if(!saved.ok) return saved;
    auditAdd('producto', 'Producto eliminado', '"' + (doomed ? doomed.name : id) + '" · producto personalizado', by || 'Administrador');
    notifyState();
    return { ok:true };
  }
  function catRestore(id, by){
    var st = catLoad();
    if(!st.overrides[id]) return { ok:false, error:'Este producto no tiene cambios para restaurar.' };
    var cur = catGetProduct(id);
    delete st.overrides[id];
    var saved = catSave(st);
    if(!saved.ok) return saved;
    auditAdd('producto', 'Producto restaurado', '"' + (cur ? cur.name : id) + '" volvió a la versión original', by || 'Administrador');
    notifyState();
    return { ok:true };
  }
  function catReset(by){
    try{ localStorage.removeItem(CATALOG_KEY); }catch(err){}
    auditAdd('producto', 'Carta restaurada', 'Se quitaron productos agregados y cambios; carta original restaurada', by || 'Administrador');
    notifyState();
    return { ok:true };
  }

  // ===== Pedidos =====
  var orders = loadOrders();
  var subs = new Set();
  var stateSubs = new Set();
  var bc = null;
  try { if('BroadcastChannel' in window) bc = new BroadcastChannel(CH); } catch(err){}

  function loadOrders(){
    try{
      var raw = localStorage.getItem(KEY);
      if(!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    }catch(err){ return []; }
  }
  function persist(){
    try{ localStorage.setItem(KEY, JSON.stringify(orders)); }catch(err){}
  }
  function emit(){
    subs.forEach(function(fn){
      try{ fn(orders.slice()); }catch(err){ console.error(err); }
    });
  }
  function emitState(){
    stateSubs.forEach(function(fn){
      try{ fn(); }catch(err){ console.error(err); }
    });
  }
  function notifyState(){
    if(bc){ try{ bc.postMessage({ type:'sync' }); }catch(err){} }
    emitState();
  }
  function commit(){
    persist();
    if(bc){ try{ bc.postMessage({ type:'sync' }); }catch(err){} }
    emit();
    emitState();
  }
  function refresh(){
    orders = loadOrders();
    emit();
    emitState();
  }
  if(bc) bc.onmessage = function(){ refresh(); };
  window.addEventListener('storage', function(e){
    if(e.key === KEY || e.key === USERS_KEY || e.key === SHIFT_KEY || e.key === CLOSURES_KEY || e.key === EMAILS_KEY || e.key === SUBS_KEY || e.key === CATALOG_KEY || e.key === SETTINGS_KEY) refresh();
  });

  function nextSeq(){
    var n = parseInt(localStorage.getItem(SEQ_KEY) || '1041', 10);
    if(!isFinite(n) || n < 1041) n = 1041;
    n += 1;
    try{ localStorage.setItem(SEQ_KEY, String(n)); }catch(err){}
    return n;
  }

  function add(order){
    var now = new Date().toISOString();
    var o = Object.assign({
      id: 'RB-' + nextSeq(),
      createdAt: now,
      updatedAt: now,
      status: 'nuevo',
      source: 'demo'
    }, order);
    if(!Array.isArray(o.items)) o.items = [];
    if(o.total == null){
      o.total = o.items.reduce(function(s, it){
        return s + (it.lineTotal != null ? it.lineTotal : (it.price || 0) * (it.qty || 1));
      }, 0);
    }
    orders.unshift(o);
    if(o.promoOptIn && o.email){ try{ addSubscriber(o.email, orderCustomerName(o), 'pedido'); }catch(err){} }
    auditAdd('pedido', 'Pedido recibido', shortId(o.id) + ' · ' + modeLabel(o) + ' · Total ' + money(orderPayable(o)) + ' · Pago solicitado: ' + (o.payment || 'Efectivo') + (o.email ? ' · Correo: ' + o.email : ''), o.source === 'cliente' ? 'Cliente' : (o.source === 'simulado' ? 'Simulación demo' : 'Sistema'), o.createdAt);
    commit();
    return o;
  }

  function update(id, patch){
    var idx = -1;
    for(var i = 0; i < orders.length; i++){ if(orders[i].id === id){ idx = i; break; } }
    if(idx < 0) return null;
    var old = Object.assign({}, orders[idx]);
    var prevStatus = old.status;
    var now = new Date().toISOString();
    orders[idx] = Object.assign({}, orders[idx], patch, { updatedAt: now });
    var updated = orders[idx];
    if(prevStatus !== 'listo' && updated.status === 'listo'){
      try{ createReadyEmail(updated); }catch(err){}
    }
    var label = shortId(updated.id) + ' · ' + modeLabel(updated);
    // Cambios de estado
    if(prevStatus !== updated.status){
      if(updated.status === 'aceptado'){
        auditAdd('pedido', 'Pedido aceptado', label, updated.acceptedBy || 'Caja', updated.acceptedAt || now);
      } else if(updated.status === 'cocina'){
        auditAdd('pedido', 'Enviado a cocina', label + ' · comanda generada para cocina', updated.sentToKitchenBy || 'Caja', updated.sentToKitchenAt || now);
      } else if(updated.status === 'listo'){
        auditAdd('pedido', 'Pedido marcado listo', label + (updated.email ? ' · aviso por correo generado para ' + updated.email : ''), updated.kitchenReadyBy || 'Cocina', updated.kitchenReadyAt || now);
      } else if(updated.status === 'entregado'){
        var pt = paymentTotals(updated);
        auditAdd('pedido', 'Pedido entregado', label + ' · Total ' + money(orderPayable(updated)) + ' · Efectivo ' + money(pt.cash) + ' · Transferencia ' + money(pt.transfer), updated.deliveredBy || 'Caja', updated.deliveredAt || now);
      } else if(updated.status === 'cancelado'){
        auditAdd('pedido', 'Pedido anulado', label + (updated.cancelReason ? ' · Motivo: ' + updated.cancelReason : ''), updated.cancelledBy || 'Administrador', now);
      } else if(updated.status === 'nuevo' && prevStatus === 'cancelado'){
        auditAdd('pedido', 'Pedido reabierto', label, updated.reopenedBy || updated.cancelledBy || 'Administrador', now);
      }
    }
    // Pagos nuevos (incluye pagos parciales de cuenta dividida)
    var oldPays = orderPayments(old);
    var newPays = orderPayments(updated);
    if(newPays.length > oldPays.length){
      newPays.slice(oldPays.length).forEach(function(p){
        var who = p.person ? p.person : 'Pago';
        auditAdd('pago', updated.status === 'entregado' ? 'Pago y entrega' : 'Pago parcial recibido',
          shortId(updated.id) + ' · ' + who + ' · ' + (p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo') + ' · ' + money(p.amount),
          p.by || updated.deliveredBy || 'Caja', p.at || now);
      });
    }
    // Descuentos
    var prevDisc = orderDiscount(old), newDisc = orderDiscount(updated);
    var discChanged = prevDisc !== newDisc || old.discountType !== updated.discountType || old.discountValue !== updated.discountValue || old.discountReason !== updated.discountReason;
    if(newDisc > 0 && discChanged){
      var dtype = updated.discountType === 'percent' ? (updated.discountValue + '%') : 'monto';
      auditAdd('descuento', 'Descuento aplicado', shortId(updated.id) + ' · ' + dtype + ' · −' + money(newDisc) + (updated.discountReason ? ' · Motivo: ' + updated.discountReason : ''), updated.discountBy || 'Administrador', updated.discountAt || now);
    } else if(prevDisc > 0 && newDisc === 0){
      auditAdd('descuento', 'Descuento quitado', shortId(updated.id) + ' · antes −' + money(prevDisc) + (old.discountReason ? ' · Motivo: ' + old.discountReason : ''), updated.discountRemovedBy || 'Administrador', now);
    }
    commit();
    return updated;
  }

  function reset(){
    orders = [];
    try{
      localStorage.removeItem(KEY);
      localStorage.removeItem(SEQ_KEY);
      localStorage.removeItem(SIM_KEY);
    }catch(err){}
    commit();
  }

  // Reinicia TODA la demo: pedidos, usuarios (se vuelven a crear los de ejemplo), turno y cierres.
  // La bitácora (AUDIT_KEY) NO se borra: se conserva y registra el reinicio.
  function resetAll(by){
    orders = [];
    try{
      localStorage.removeItem(KEY);
      localStorage.removeItem(SEQ_KEY);
      localStorage.removeItem(SIM_KEY);
      localStorage.removeItem(USERS_KEY);
      localStorage.removeItem(SHIFT_KEY);
      localStorage.removeItem(CLOSURES_KEY);
      localStorage.removeItem(EMAILS_KEY);
      localStorage.removeItem(SUBS_KEY);
      localStorage.removeItem(CATALOG_KEY);
      localStorage.removeItem(SETTINGS_KEY);
    }catch(err){}
    auditAdd('sistema', 'Demo reiniciada', 'Se borraron pedidos, usuarios, turno, cierres, correos y configuración de la demo. La bitácora se conserva.', by || 'Administrador');
    readyPromise = null;
    commit();
  }

  function get(id){
    for(var i = 0; i < orders.length; i++){ if(orders[i].id === id) return orders[i]; }
    return null;
  }
  function subscribe(fn){
    subs.add(fn);
    try{ fn(orders.slice()); }catch(err){ console.error(err); }
    return function(){ subs.delete(fn); };
  }
  function subscribeState(fn){
    stateSubs.add(fn);
    return function(){ stateSubs.delete(fn); };
  }

  // ===== Correos de aviso al cliente y suscriptores de promociones (DEMO LOCAL) =====
  function normalizeEmail(v){ return String(v == null ? '' : v).trim().toLowerCase(); }
  function isValidEmail(v){ return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '')); }
  function orderCustomerName(o){
    if(o.customer) return String(o.customer).replace(/\s*\(demo\)\s*/i, '').trim() || String(o.customer).trim();
    var c = String(o.contact || '').split('·')[0].trim();
    return c.replace(/\s*\(demo\)\s*/i, '').trim() || c;
  }
  function loadEmails(){
    try{ var a = JSON.parse(localStorage.getItem(EMAILS_KEY) || '[]'); return Array.isArray(a) ? a : []; }catch(err){ return []; }
  }
  function saveEmails(a){
    try{ localStorage.setItem(EMAILS_KEY, JSON.stringify(a)); }catch(err){}
  }
  function listEmails(){ return loadEmails(); }
  function loadSubs(){
    try{ var a = JSON.parse(localStorage.getItem(SUBS_KEY) || '[]'); return Array.isArray(a) ? a : []; }catch(err){ return []; }
  }
  function saveSubs(a){
    try{ localStorage.setItem(SUBS_KEY, JSON.stringify(a)); }catch(err){}
  }
  function listSubscribers(){ return loadSubs(); }
  function addSubscriber(email, name, source){
    var em = normalizeEmail(email);
    if(!isValidEmail(em)) return null;
    var subs = loadSubs();
    var idx = -1;
    for(var i = 0; i < subs.length; i++){ if(subs[i].email === em){ idx = i; break; } }
    if(idx >= 0){
      if(name && !subs[idx].name) subs[idx].name = name;
      subs[idx].updatedAt = new Date().toISOString();
    } else {
      subs.unshift({ email: em, name: name || '', at: new Date().toISOString(), source: source || 'pedido' });
    }
    saveSubs(subs);
    return em;
  }
  function buildReadyEmail(o){
    var to = normalizeEmail(o.email || '');
    if(!isValidEmail(to)) return null;
    var name = orderCustomerName(o) || 'cliente';
    var num = shortId(o.id);
    var summary = (o.items || []).map(function(it){ return (it.qty || 1) + '× ' + it.name; }).join(', ');
    var subject, body, kind;
    var totalLine = 'Total: ' + money(orderPayable(o));
    if(o.mode === 'Domicilio'){
      kind = 'enviado';
      subject = '🛵 Tu pedido ' + num + ' ya fue enviado — Retro Bull';
      body = '¡Hola ' + name + '!\n\nTu pedido ' + num + ' de Retro Bull ya fue enviado. 🛵\n\nDirección de entrega: ' + (o.address || '—') + '\nPedido: ' + summary + '\n' + totalLine + '\nPago: ' + (o.payment || 'Efectivo') + '\n\nSi tienes alguna duda, responde a este correo.\n\n¡Gracias por tu compra!\nRetro Bull · Burger & Grill · Bello';
    } else if(o.mode === 'Para llevar'){
      kind = 'listo';
      subject = '✅ Tu pedido ' + num + ' está listo para recoger — Retro Bull';
      body = '¡Hola ' + name + '!\n\nTu pedido ' + num + ' en Retro Bull está listo. ✅\nPuedes pasar a recogerlo por Cra. 54 # 33-44, Barrio Obrero, Bello.\n\nPedido: ' + summary + '\n' + totalLine + '\n\n¡Te esperamos!\nRetro Bull · Burger & Grill';
    } else {
      kind = 'listo';
      subject = '✅ Tu pedido ' + num + ' está listo — Retro Bull';
      body = '¡Hola ' + name + '!\n\nTu pedido ' + num + ' en Retro Bull está listo. ✅\nYa lo llevamos a tu mesa' + (o.table ? ' (' + o.table + ')' : '') + '.\n\nPedido: ' + summary + '\n' + totalLine + '\n\n¡Buen provecho!\nRetro Bull · Burger & Grill';
    }
    var at = new Date().toISOString();
    return {
      id: 'EM-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      orderId: o.id, to: to, name: name, kind: kind, mode: o.mode || 'Mesa',
      subject: subject, text: body, at: at, simulated: true,
      mailto: 'mailto:' + to + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body)
    };
  }
  function createReadyEmail(o){
    var rec = buildReadyEmail(o);
    if(!rec) return null;
    var list = loadEmails();
    list.unshift(rec);
    if(list.length > 60) list = list.slice(0, 60);
    saveEmails(list);
    return rec;
  }

  // ===== Plantillas de pedidos simulados (datos de ejemplo) =====
  var TEMPLATES = [
    {
      mode:'Mesa', table:'4', customer:'', contact:'Ana (demo) · 300 000 0000', phone:'300 000 0000', email:'ana.demo@ejemplo.com', promoOptIn:true,
      address:'', ref:'', payment:'Efectivo', groupMode:true, source:'simulado',
      items:[
        { id:'clasica', name:'Smash Clásica', qty:2, price:22900, guest:'Ana', note:'sin pepinillo' },
        { id:'porcion-papas', name:'Porción de papas', qty:1, price:5000, guest:'Luis', note:'' },
        { id:'soda-cherry', name:'Cherry Cola', qty:1, price:6000, guest:'Ana', note:'' }
      ]
    },
    {
      mode:'Para llevar', table:'', customer:'Carlos (demo)', contact:'Carlos (demo) · 300 000 0001', phone:'300 000 0001', email:'carlos.demo@ejemplo.com', promoOptIn:true,
      address:'', ref:'', payment:'Efectivo', groupMode:false, source:'simulado',
      items:[
        { id:'super', name:'Super Smash', qty:1, price:25900, guest:'', note:'sin cebolla' },
        { id:'papas-retro', name:'Papas Retro', qty:1, price:23900, guest:'', note:'' },
        { id:'soda-mango', name:'Mango Biche', qty:1, price:6000, guest:'', note:'' }
      ]
    },
    {
      mode:'Domicilio', table:'', customer:'María (demo)', contact:'María (demo) · 300 000 0002', phone:'300 000 0002', email:'maria.demo@ejemplo.com', promoOptIn:false,
      address:'Cra. 50 # 32-18, Bello (demo)', ref:'Casa de rejas negras (demo)', payment:'Transferencia', groupMode:false, source:'simulado',
      items:[
        { id:'rel-mexicana', name:'Rellena Mexicana', qty:1, price:23900, guest:'', note:'sin jalapeños' },
        { id:'gas-coca350', name:'Coca-Cola 350 ml', qty:1, price:5500, guest:'', note:'' }
      ]
    },
    {
      mode:'Mesa', table:'7', customer:'', contact:'Andrés (demo) · 300 000 0003', phone:'300 000 0003', email:'andres.demo@ejemplo.com', promoOptIn:true,
      address:'', ref:'', payment:'Transferencia', groupMode:true, source:'simulado',
      items:[
        { id:'rel-argentina', name:'Rellena Argentina', qty:1, price:23900, guest:'Andrés', note:'sin chimichurri' },
        { id:'papas-retro', name:'Papas Retro', qty:1, price:23900, guest:'Sofía', note:'' },
        { id:'gas-coca350', name:'Coca-Cola 350 ml', qty:2, price:5500, guest:'', note:'' }
      ]
    }
  ];

  function simulate(){
    var idx = 0;
    try{ idx = parseInt(localStorage.getItem(SIM_KEY) || '0', 10) || 0; }catch(err){}
    var tpl = TEMPLATES[idx % TEMPLATES.length];
    try{ localStorage.setItem(SIM_KEY, String(idx + 1)); }catch(err){}
    var items = tpl.items.map(function(it){
      return Object.assign({}, it, { lineTotal: it.qty * it.price });
    });
    var total = items.reduce(function(s, it){ return s + it.lineTotal; }, 0);
    var order = Object.assign({}, tpl, { items: items, total: total, source:'simulado' });
    return add(order);
  }

  // ===== Usuarios / login (DEMO local; en producción va con backend) =====
  function makeId(prefix){
    var rnd = '';
    try{
      var a = new Uint8Array(4); crypto.getRandomValues(a);
      for(var i = 0; i < a.length; i++) rnd += a[i].toString(16).padStart(2, '0');
    }catch(err){ rnd = Math.random().toString(36).slice(2, 10); }
    return prefix + '-' + Date.now().toString(36) + '-' + rnd;
  }
  function randomSalt(){
    try{
      var a = new Uint8Array(12); crypto.getRandomValues(a);
      return Array.prototype.map.call(a, function(b){ return b.toString(16).padStart(2, '0'); }).join('');
    }catch(err){
      return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    }
  }
  function bufToHex(buf){
    return Array.prototype.map.call(new Uint8Array(buf), function(b){ return b.toString(16).padStart(2, '0'); }).join('');
  }
  async function hashPassword(password, salt){
    var txt = String(salt) + ':' + String(password);
    try{
      if(window.crypto && crypto.subtle && crypto.subtle.digest){
        var data = new TextEncoder().encode(txt);
        var h = await crypto.subtle.digest('SHA-256', data);
        return bufToHex(h);
      }
    }catch(err){}
    // Respaldo débil solo si crypto.subtle no está disponible (demo).
    var h1 = 2166136261;
    for(var i = 0; i < txt.length; i++){ h1 ^= txt.charCodeAt(i); h1 = Math.imul(h1, 16777619); }
    return 'fnv' + (h1 >>> 0).toString(16);
  }
  function loadUsers(){
    try{
      var arr = JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    }catch(err){ return []; }
  }
  function saveUsers(arr){
    try{ localStorage.setItem(USERS_KEY, JSON.stringify(arr)); }catch(err){}
  }
  function publicUser(u){
    return u ? { id:u.id, name:u.name, username:u.username, role:u.role, active:!!u.active, createdAt:u.createdAt } : null;
  }
  async function makeUser(name, username, role, password){
    var salt = randomSalt();
    return {
      id: makeId('U'),
      name: name,
      username: username,
      role: role,
      active: true,
      salt: salt,
      hash: await hashPassword(password, salt),
      createdAt: new Date().toISOString()
    };
  }

  var readyPromise = null;
  function ensureReady(){
    if(readyPromise) return readyPromise;
    readyPromise = (async function(){
      var users = loadUsers();
      if(!users.length){
        var admin = await makeUser('Administrador', 'admin', 'admin', 'RetroBull2026');
        var cashier = await makeUser('Cajero 1', 'cajero1', 'cajero', 'Caja2026');
        saveUsers([admin, cashier]);
      }
    })();
    return readyPromise;
  }

  async function login(username, password){
    await ensureReady();
    var uname = String(username || '').trim().toLowerCase();
    var users = loadUsers();
    var u = null;
    for(var i = 0; i < users.length; i++){ if(String(users[i].username).toLowerCase() === uname){ u = users[i]; break; } }
    if(!u || !u.active) return { ok:false, error:'Usuario o clave incorrectos.' };
    var h = await hashPassword(password, u.salt);
    if(h !== u.hash) return { ok:false, error:'Usuario o clave incorrectos.' };
    return { ok:true, user: publicUser(u) };
  }
  function listUsers(){
    return loadUsers().map(publicUser).sort(function(a, b){
      if(a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'es');
    });
  }
  async function addUser(data){
    await ensureReady();
    var name = String(data.name || '').trim();
    var username = String(data.username || '').trim().toLowerCase();
    var role = data.role === 'admin' ? 'admin' : 'cajero';
    var password = String(data.password || '');
    if(name.length < 2) return { ok:false, error:'Escribe el nombre (mínimo 2 letras).' };
    if(!/^[a-z0-9._-]{3,20}$/.test(username)) return { ok:false, error:'El usuario debe tener entre 3 y 20 caracteres (minúsculas, números, punto, guion o _).' };
    if(password.length < 4) return { ok:false, error:'La clave debe tener al menos 4 caracteres.' };
    var users = loadUsers();
    for(var i = 0; i < users.length; i++){
      if(String(users[i].username).toLowerCase() === username) return { ok:false, error:'Ese usuario ya existe.' };
    }
    var u = await makeUser(name, username, role, password);
    users.push(u);
    saveUsers(users);
    notifyState();
    return { ok:true, user: publicUser(u) };
  }
  async function changeOwnPassword(userId, currentPassword, newPassword){
    var users = loadUsers();
    var u = users.find(function(x){ return x.id === userId; });
    if(!u) return { ok:false, error:'Usuario no encontrado.' };
    var h = await hashPassword(currentPassword, u.salt);
    if(h !== u.hash) return { ok:false, error:'La clave actual no es correcta.' };
    if(String(newPassword).length < 4) return { ok:false, error:'La nueva clave debe tener al menos 4 caracteres.' };
    var salt = randomSalt();
    u.salt = salt;
    u.hash = await hashPassword(newPassword, salt);
    saveUsers(users);
    notifyState();
    return { ok:true };
  }
  async function resetPassword(userId, newPassword){
    if(String(newPassword).length < 4) return { ok:false, error:'La nueva clave debe tener al menos 4 caracteres.' };
    var users = loadUsers();
    var u = users.find(function(x){ return x.id === userId; });
    if(!u) return { ok:false, error:'Usuario no encontrado.' };
    var salt = randomSalt();
    u.salt = salt;
    u.hash = await hashPassword(newPassword, salt);
    saveUsers(users);
    notifyState();
    return { ok:true };
  }
  function setUserActive(userId, active, actorId){
    var users = loadUsers();
    var u = users.find(function(x){ return x.id === userId; });
    if(!u) return { ok:false, error:'Usuario no encontrado.' };
    if(!active){
      if(u.id === actorId) return { ok:false, error:'No puedes desactivar tu propio usuario mientras lo estás usando.' };
      if(u.role === 'admin'){
        var admins = users.filter(function(x){ return x.role === 'admin' && x.active; }).length;
        if(admins <= 1) return { ok:false, error:'Debe quedar al menos un administrador activo.' };
      }
    }
    u.active = !!active;
    saveUsers(users);
    notifyState();
    return { ok:true };
  }

  // ===== Turno / caja (apertura, cierre, historial) =====
  function getShift(){
    try{
      var raw = localStorage.getItem(SHIFT_KEY);
      if(!raw) return null;
      var s = JSON.parse(raw);
      return (s && s.status === 'open') ? s : null;
    }catch(err){ return null; }
  }
  function openShift(data){
    var existing = getShift();
    if(existing) return existing;
    var s = {
      id: makeId('T'),
      openedBy: data.openedBy || '',
      openedByName: data.openedByName || '',
      openedAt: new Date().toISOString(),
      base: Math.max(0, Math.round(Number(data.base) || 0)),
      status: 'open',
      purchases: []
    };
    try{ localStorage.setItem(SHIFT_KEY, JSON.stringify(s)); }catch(err){}
    auditAdd('caja', 'Caja abierta', 'Base inicial ' + money(s.base) + ' · turno iniciado', s.openedByName || s.openedBy || 'Caja', s.openedAt);
    notifyState();
    return s;
  }
  function listClosures(){
    try{
      var arr = JSON.parse(localStorage.getItem(CLOSURES_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    }catch(err){ return []; }
  }
  // ===== Pagos, descuentos y cuentas divididas =====
  function orderSubtotal(o){ return Math.max(0, Number(o && (o.subtotal != null ? o.subtotal : o.total)) || 0); }
  function orderDiscount(o){ return Math.max(0, Number(o && o.discountAmount) || 0); }
  function orderPayable(o){ return Math.max(0, orderSubtotal(o) - orderDiscount(o)); }
  function orderPayments(o){
    if(!o) return [];
    if(Array.isArray(o.payments)) return o.payments.slice();
    // Compatibilidad con pedidos entregados antes de existir el arreglo de pagos:
    if(o.status === 'entregado'){
      return [{
        id: 'legacy-' + o.id,
        method: o.payment === 'Transferencia' ? 'Transferencia' : 'Efectivo',
        amount: orderPayable(o),
        at: o.deliveredAt || o.updatedAt || o.createdAt,
        by: o.deliveredBy || '',
        person: '',
        shiftId: o.shiftId || ''
      }];
    }
    return [];
  }
  function orderPaid(o){
    return orderPayments(o).reduce(function(s, p){ return s + (Number(p.amount) || 0); }, 0);
  }
  function orderBalance(o){ return Math.max(0, orderPayable(o) - orderPaid(o)); }
  function paymentTotals(o){
    var cash = 0, transfer = 0;
    orderPayments(o).forEach(function(p){
      var amt = Number(p.amount) || 0;
      if(p.method === 'Transferencia') transfer += amt; else cash += amt;
    });
    return { cash: cash, transfer: transfer, total: cash + transfer };
  }
  function purchaseTotals(purchases){
    var cash = 0, transfer = 0;
    (purchases || []).forEach(function(p){
      var a = Number(p && p.amount) || 0;
      if(p.method === 'Transferencia') transfer += a; else cash += a;
    });
    return { cash: cash, transfer: transfer, total: cash + transfer };
  }
  function getShiftPurchases(){
    var sh = getShift();
    return (sh && Array.isArray(sh.purchases)) ? sh.purchases.slice() : [];
  }
  function getPurchasesForShift(shiftId){
    var sh = getShift();
    if(sh && sh.id === shiftId && Array.isArray(sh.purchases)) return sh.purchases.slice();
    var cls = listClosures();
    for(var i = 0; i < cls.length; i++){
      if(cls[i].id === shiftId && Array.isArray(cls[i].purchases)) return cls[i].purchases.slice();
    }
    return [];
  }
  function addPurchase(data){
    var sh = getShift();
    if(!sh) return { ok:false, error:'No hay una caja abierta.' };
    var desc = String(data.desc || '').trim();
    var amount = Math.round(Number(data.amount) || 0);
    if(desc.length < 2) return { ok:false, error:'Escribe qué se compró (mínimo 2 letras).' };
    if(amount <= 0) return { ok:false, error:'El costo debe ser mayor a 0.' };
    if(!Array.isArray(sh.purchases)) sh.purchases = [];
    var p = {
      id: makeId('C'),
      desc: desc.slice(0, 60),
      amount: amount,
      method: data.method === 'Transferencia' ? 'Transferencia' : 'Efectivo',
      note: String(data.note || '').trim().slice(0, 60),
      at: new Date().toISOString(),
      by: data.by || ''
    };
    sh.purchases.push(p);
    try{ localStorage.setItem(SHIFT_KEY, JSON.stringify(sh)); }catch(err){}
    auditAdd('compra', 'Compra registrada', p.desc + ' · ' + money(p.amount) + ' · ' + p.method + (p.note ? ' · ' + p.note : ''), p.by || 'Caja', p.at);
    notifyState();
    return { ok:true, purchase: p };
  }
  function removePurchase(id, by){
    var sh = getShift();
    if(!sh || !Array.isArray(sh.purchases)) return { ok:false, error:'No hay una caja abierta.' };
    var before = sh.purchases.length;
    var doomed = sh.purchases.filter(function(p){ return p.id === id; })[0];
    sh.purchases = sh.purchases.filter(function(p){ return p.id !== id; });
    if(sh.purchases.length === before) return { ok:false, error:'Compra no encontrada.' };
    try{ localStorage.setItem(SHIFT_KEY, JSON.stringify(sh)); }catch(err){}
    if(doomed) auditAdd('compra', 'Compra eliminada', doomed.desc + ' · ' + money(doomed.amount) + ' · ' + doomed.method, by || 'Administrador');
    notifyState();
    return { ok:true };
  }

  function paymentsForShift(shiftId){
    var out = [];
    orders.forEach(function(o){
      if(Array.isArray(o.payments)){
        o.payments.forEach(function(p){
          if(!p) return;
          var sid = p.shiftId || o.shiftId;
          if(sid === shiftId) out.push({ order: o, payment: p });
        });
      } else if(o.status === 'entregado' && o.shiftId === shiftId){
        var synth = { method: o.payment === 'Transferencia' ? 'Transferencia' : 'Efectivo', amount: orderPayable(o), at: o.deliveredAt || o.updatedAt, by: o.deliveredBy || '', shiftId: shiftId };
        out.push({ order: o, payment: synth });
      }
    });
    return out;
  }
  function shiftTotals(shiftId){
    var pairs = paymentsForShift(shiftId);
    var cash = 0, transfer = 0;
    pairs.forEach(function(pair){
      var amt = Number(pair.payment.amount) || 0;
      if(pair.payment.method === 'Transferencia') transfer += amt; else cash += amt;
    });
    var delivered = orders.filter(function(o){ return o.status === 'entregado' && o.shiftId === shiftId; });
    var discounts = 0;
    delivered.forEach(function(o){ discounts += orderDiscount(o); });
    var purchases = getPurchasesForShift(shiftId);
    var pp = purchaseTotals(purchases);
    return {
      orders: delivered, payments: pairs.map(function(x){ return x.payment; }),
      cash: cash, transfer: transfer, total: cash + transfer,
      count: delivered.length, discounts: discounts,
      purchases: purchases, purchaseCash: pp.cash, purchaseTransfer: pp.transfer, purchaseTotal: pp.total
    };
  }
  function closeShift(data){
    var closures = listClosures();
    var maxNum = 0;
    closures.forEach(function(c){ if((c.number || 0) > maxNum) maxNum = c.number; });
    var closure = {
      number: maxNum + 1,
      id: data.id,
      openedBy: data.openedBy || '',
      openedByName: data.openedByName || '',
      openedAt: data.openedAt || new Date().toISOString(),
      closedBy: data.closedBy || '',
      closedByName: data.closedByName || '',
      closedAt: new Date().toISOString(),
      base: Math.round(Number(data.base) || 0),
      cashSales: Math.round(Number(data.cashSales) || 0),
      transferSales: Math.round(Number(data.transferSales) || 0),
      totalSales: Math.round(Number(data.totalSales) || 0),
      expectedCash: Math.round(Number(data.expectedCash) || 0),
      countedCash: Math.round(Number(data.countedCash) || 0),
      difference: Math.round(Number(data.difference) || 0),
      ordersCount: Number(data.ordersCount) || 0,
      discounts: Math.round(Number(data.discounts) || 0),
      purchaseTotal: Math.round(Number(data.purchaseTotal) || 0),
      purchaseCash: Math.round(Number(data.purchaseCash) || 0),
      purchaseTransfer: Math.round(Number(data.purchaseTransfer) || 0),
      purchases: Array.isArray(data.purchases) ? data.purchases.slice() : [],
      orders: Array.isArray(data.orders) ? data.orders.slice() : [],
      products: Array.isArray(data.products) ? data.products.slice() : [],
      invoices: Array.isArray(data.invoices) ? data.invoices.slice() : []
    };
    closures.unshift(closure);
    try{
      localStorage.setItem(CLOSURES_KEY, JSON.stringify(closures));
      localStorage.removeItem(SHIFT_KEY);
    }catch(err){}
    // El turno se cierra sin pedidos activos (se valida en Caja). Conservamos solo activos por seguridad.
    orders = orders.filter(function(o){ return ['nuevo','aceptado','cocina','listo'].indexOf(o.status) >= 0; });
    auditAdd('caja', 'Cierre de caja guardado', 'Cierre #' + closure.number + ' · Ventas ' + money(closure.totalSales) + ' · Efectivo ' + money(closure.cashSales) + ' · Transferencia ' + money(closure.transferSales) + ' · Compras ' + money(closure.purchaseTotal) + ' · ' + (closure.difference === 0 ? 'Cuadra' : (closure.difference > 0 ? 'Sobran ' + money(closure.difference) : 'Faltan ' + money(-closure.difference))), closure.closedByName || closure.closedBy || 'Caja', closure.closedAt);
    commit();
    return closure;
  }
  // ===== Cierres de ejemplo para probar reportes (van marcados example:true) =====
  var EXAMPLE_CLOSURE_DEFS = [
    { daysAgo: 0, discountPct: 5, cashRatio: 0.65, orders: 3, difference: 0,
      items: [{id:'clasica',qty:2},{id:'super',qty:1},{id:'papas-retro',qty:1},{id:'soda-cherry',qty:2},{id:'gas-coca350',qty:1}],
      purchases: [{desc:'Pan artesanal', amount:12000, method:'Efectivo'},{desc:'Bolsas', amount:3500, method:'Efectivo'}] },
    { daysAgo: 1, discountPct: 0, cashRatio: 0.45, orders: 4, difference: -1500,
      items: [{id:'rel-americana',qty:2},{id:'rel-mexicana',qty:1},{id:'papas-retro',qty:1},{id:'chuzo-retro',qty:1},{id:'soda-mango',qty:2},{id:'gas-coca350',qty:2}],
      purchases: [{desc:'Empaques', amount:18000, method:'Efectivo'},{desc:'Salsas', amount:9000, method:'Transferencia'}] },
    { daysAgo: 6, discountPct: 8, cashRatio: 0.55, orders: 4, difference: 0,
      items: [{id:'clasica',qty:3},{id:'oklahoma',qty:2},{id:'porcion-papas',qty:2},{id:'soda-cereza',qty:2},{id:'gas-coca350',qty:2}],
      purchases: [{desc:'Carne', amount:65000, method:'Transferencia'}] },
    { daysAgo: 14, discountPct: 10, cashRatio: 0.5, orders: 4, difference: 0,
      items: [{id:'super',qty:2},{id:'rel-colombiana',qty:2},{id:'papas-retro',qty:2},{id:'soda-mango',qty:1},{id:'gas-agua600',qty:2}],
      purchases: [{desc:'Verduras', amount:18000, method:'Efectivo'},{desc:'Empaques', amount:22000, method:'Transferencia'}] },
    { daysAgo: 35, discountPct: 0, cashRatio: 0.6, orders: 6, difference: 0,
      items: [{id:'clasica',qty:4},{id:'super',qty:2},{id:'rel-argentina',qty:2},{id:'chuzo-retro',qty:2},{id:'papas-retro',qty:1},{id:'soda-cherry',qty:3},{id:'gas-coca350',qty:4},{id:'gas-agua600',qty:2}],
      purchases: [{desc:'Insumos semana', amount:45000, method:'Efectivo'},{desc:'Domicilio proveedor', amount:15000, method:'Transferencia'}] },
    { daysAgo: 70, discountPct: 5, cashRatio: 0.5, orders: 5, difference: 2000,
      items: [{id:'oklahoma',qty:3},{id:'rel-italiana',qty:2},{id:'rel-mexicana',qty:2},{id:'porcion-papas',qty:3},{id:'soda-mango',qty:3},{id:'gas-fuze400',qty:2},{id:'gas-coca350',qty:2}],
      purchases: [{desc:'Pan', amount:20000, method:'Efectivo'}] },
    { daysAgo: 150, discountPct: 0, cashRatio: 0.58, orders: 6, difference: 0,
      items: [{id:'clasica',qty:5},{id:'super',qty:2},{id:'rel-americana',qty:2},{id:'papas-retro',qty:2},{id:'soda-cherry',qty:4},{id:'gas-coca350',qty:3},{id:'gas-agua600',qty:2}],
      purchases: [{desc:'Insumos', amount:60000, method:'Efectivo'},{desc:'Proveedor', amount:25000, method:'Transferencia'}] },
    { daysAgo: 400, discountPct: 0, cashRatio: 0.5, orders: 4, difference: 0,
      items: [{id:'clasica',qty:3},{id:'oklahoma',qty:2},{id:'rel-colombiana',qty:1},{id:'papas-retro',qty:1},{id:'soda-mango',qty:2},{id:'gas-coca350',qty:2}],
      purchases: [{desc:'Insumos', amount:35000, method:'Efectivo'}] }
  ];

  function buildExampleClosure(def, number, now){
    var closed = new Date(now.getTime() - def.daysAgo * 86400000);
    closed.setHours(20, 30, 0, 0);
    if(closed.getTime() > now.getTime()) closed = new Date(now.getTime() - 45 * 60000);
    var opened = new Date(closed.getTime() - 5 * 3600000);
    var map = {};
    var exCatalog = catGetAll();
    (def.items || []).forEach(function(it){
      var c = null;
      for(var i = 0; i < exCatalog.length; i++){ if(exCatalog[i].id === it.id){ c = exCatalog[i]; break; } }
      if(!c) return;
      if(!map[c.id]) map[c.id] = { id:c.id, name:c.name, cat:c.cat, family:c.family, price:c.price, qty:0, total:0 };
      map[c.id].qty += Number(it.qty) || 0;
    });
    var products = Object.keys(map).map(function(k){ var r = map[k]; r.total = r.qty * r.price; return r; });
    var gross = products.reduce(function(s, r){ return s + r.total; }, 0);
    var disc = def.discountPct ? Math.round(gross * def.discountPct / 100 / 100) * 100 : 0;
    var net = gross - disc;
    var purchases = (def.purchases || []).map(function(p, idx){
      return {
        id: 'EJ-C-' + number + '-' + idx, desc: p.desc, amount: Math.round(Number(p.amount) || 0),
        method: p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo', note: p.note || '',
        at: new Date(closed.getTime() - (idx + 1) * 1800000).toISOString(), by: 'Ejemplo demo'
      };
    });
    var pur = purchaseTotals(purchases);
    var cashSales = Math.round(net * (def.cashRatio != null ? def.cashRatio : 0.6));
    var transferSales = net - cashSales;
    var nOrders = Math.max(1, Math.min(8, Number(def.orders) || 3));
    var baseShare = Math.floor(net / nOrders), rem = net - baseShare * nOrders;
    var orders = [];
    var cashLeft = cashSales, transLeft = transferSales;
    for(var k = 0; k < nOrders; k++){
      var total = baseShare + (k === 0 ? rem : 0);
      var cashPart;
      if(k === nOrders - 1){
        cashPart = cashLeft;
      } else {
        cashPart = Math.round(total * cashSales / net);
        var maxCash = Math.min(total, cashLeft);
        var minCash = Math.max(0, total - transLeft);
        cashPart = Math.max(minCash, Math.min(maxCash, cashPart));
      }
      var transPart = total - cashPart;
      cashLeft -= cashPart; transLeft -= transPart;
      var mode = k === 0 ? 'Mesa' : (k % 3 === 1 ? 'Para llevar' : (k % 3 === 2 ? 'Domicilio' : 'Mesa'));
      orders.push({
        id: 'EJ-' + number + '-' + (k + 1), mode: mode, table: mode === 'Mesa' ? String(2 + ((number + k) % 7)) : '',
        payment: cashPart >= transPart ? 'Efectivo' : 'Transferencia', total: total, cash: cashPart, transfer: transPart,
        at: new Date(closed.getTime() - (nOrders - k) * 15 * 60000).toISOString()
      });
    }
    var base = 100000;
    var expected = base + cashSales - pur.cash;
    var diff = Number(def.difference) || 0;
    var counted = expected + diff;
    return {
      number: number,
      id: 'EJ-T-' + number,
      openedBy: 'ejemplo', openedByName: 'Ejemplo demo',
      openedAt: opened.toISOString(),
      closedBy: 'ejemplo', closedByName: 'Ejemplo demo',
      closedAt: closed.toISOString(),
      base: base,
      cashSales: cashSales, transferSales: transferSales, totalSales: net,
      expectedCash: expected, countedCash: counted, difference: diff,
      ordersCount: nOrders, discounts: disc,
      purchaseTotal: pur.total, purchaseCash: pur.cash, purchaseTransfer: pur.transfer,
      purchases: purchases, orders: orders, products: products, invoices: [],
      example: true
    };
  }

  function addExampleClosures(by){
    var closures = listClosures().filter(function(c){ return !c.example; });
    var maxNum = 0;
    closures.forEach(function(c){ if((c.number || 0) > maxNum) maxNum = c.number; });
    var now = new Date();
    var ordered = EXAMPLE_CLOSURE_DEFS.slice().sort(function(a, b){ return b.daysAgo - a.daysAgo; });
    var added = 0;
    ordered.forEach(function(def){
      maxNum += 1;
      closures.push(buildExampleClosure(def, maxNum, now));
      added += 1;
    });
    closures.sort(function(a, b){ return new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime(); });
    try{ localStorage.setItem(CLOSURES_KEY, JSON.stringify(closures)); }catch(err){}
    auditAdd('reporte', 'Cierres de ejemplo cargados', added + ' cierres de ejemplo para probar reportes', by || 'Administrador');
    notifyState();
    return added;
  }
  function removeExampleClosures(by){
    var closures = listClosures();
    var kept = closures.filter(function(c){ return !c.example; });
    var removed = closures.length - kept.length;
    try{ localStorage.setItem(CLOSURES_KEY, JSON.stringify(kept)); }catch(err){}
    auditAdd('reporte', 'Cierres de ejemplo quitados', removed + ' cierres de ejemplo eliminados', by || 'Administrador');
    notifyState();
    return removed;
  }

  function inventoryRows(shiftId){
    var delivered = orders.filter(function(o){ return o.status === 'entregado' && o.shiftId === shiftId; });
    var sold = {};
    delivered.forEach(function(o){
      (o.items || []).forEach(function(it){
        var key = it.id || it.name;
        sold[key] = (sold[key] || 0) + (Number(it.qty) || 0);
      });
    });
    return catGetAll().map(function(it){
      var qty = sold[it.id] || 0;
      return { id:it.id, name:it.name, cat:it.cat, family:it.family, price:it.price, qty:qty, total: qty * it.price };
    });
  }
  function inventoryFamilies(rows){
    var map = {};
    FAMILY_ORDER.forEach(function(n){ map[n] = { name:n, qty:0, total:0 }; });
    (rows || []).forEach(function(r){
      var fam = r.family || 'Otros';
      if(!map[fam]) map[fam] = { name:fam, qty:0, total:0 };
      map[fam].qty += Number(r.qty) || 0;
      map[fam].total += Number(r.total) || 0;
    });
    return FAMILY_ORDER.map(function(n){ return map[n]; });
  }

  // ===== Configuración del negocio: marca, logo, métodos de pago y cuentas/llaves =====
  var DEFAULT_SETTINGS = {
    name: 'Retro Bull',
    tagline: 'Burger & Grill',
    location: 'Barrio Obrero · Bello',
    heroSlogan: 'La smash más rápida de Bello',
    address: 'Cra. 54 # 33-44, Barrio Obrero, Bello',
    whatsapp: '312 635 7425',
    logo: '',
    payment: { cash: true, transfer: true },
    accounts: [
      { id: 'acc-default-1', bank: '', type: 'Llave', number: '316 465 7690', holder: 'Mario Jerez', note: '' }
    ]
  };

  function settingsClone(v){ return JSON.parse(JSON.stringify(v)); }
  function settingsText(v, max){ return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 80); }
  function settingsAccountId(){
    return 'acc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }
  function settingsLogoOk(img){
    if(!img) return true;
    if(String(img).length > 1600000) return false;
    return /^(data:image\/(png|jpe?g|webp);base64,|assets\/)/.test(String(img));
  }
  function defaultSettings(){ return settingsClone(DEFAULT_SETTINGS); }

  function normalizeSettings(raw){
    var d = defaultSettings();
    var src = (raw && typeof raw === 'object') ? raw : {};
    var out = {};
    out.name = settingsText(src.name, 40) || d.name;
    out.tagline = settingsText(src.tagline, 40);
    out.location = settingsText(src.location, 60);
    out.heroSlogan = settingsText(src.heroSlogan, 80) || d.heroSlogan;
    out.address = settingsText(src.address, 90);
    out.whatsapp = settingsText(src.whatsapp, 30);
    var logo = String(src.logo == null ? '' : src.logo).trim();
    out.logo = settingsLogoOk(logo) ? logo : '';
    var pay = (src.payment && typeof src.payment === 'object') ? src.payment : {};
    out.payment = { cash: pay.cash !== false, transfer: pay.transfer !== false };
    var accs = [];
    if(Array.isArray(src.accounts)){
      src.accounts.forEach(function(a){
        if(!a || typeof a !== 'object') return;
        var number = settingsText(a.number, 50);
        var holder = settingsText(a.holder, 60);
        if(!number || !holder) return;
        accs.push({
          id: settingsText(a.id, 40) || settingsAccountId(),
          bank: settingsText(a.bank, 40),
          type: settingsText(a.type, 30) || 'Llave',
          number: number,
          holder: holder,
          note: settingsText(a.note, 90)
        });
      });
    } else if(src.accounts === undefined){
      accs = settingsClone(d.accounts);
    }
    if(accs.length > 8) accs = accs.slice(0, 8);
    out.accounts = accs;
    // Si no hay cuentas, no se puede ofrecer transferencia.
    if(!out.accounts.length) out.payment.transfer = false;
    if(!out.payment.cash && !out.payment.transfer) out.payment.cash = true;
    return out;
  }

  function settingsLoad(){
    try{
      var raw = localStorage.getItem(SETTINGS_KEY);
      if(!raw) return defaultSettings();
      return normalizeSettings(JSON.parse(raw));
    }catch(err){ return defaultSettings(); }
  }

  function getSettings(){
    return settingsClone(settingsLoad());
  }

  function saveSettings(data, by){
    var prevSettings = settingsLoad();
    var src = (data && typeof data === 'object') ? data : {};
    var name = settingsText(src.name, 40);
    if(name.length < 2) return { ok:false, error:'Escribe el nombre del negocio (mínimo 2 letras).' };
    var tagline = settingsText(src.tagline, 40);
    var location = settingsText(src.location, 60);
    var heroSlogan = settingsText(src.heroSlogan, 80);
    if(heroSlogan.length < 3) return { ok:false, error:'Escribe la frase de portada (mínimo 3 letras).' };
    var address = settingsText(src.address, 90);
    var whatsapp = settingsText(src.whatsapp, 30);
    var logo = String(src.logo == null ? '' : src.logo).trim();
    if(logo && !settingsLogoOk(logo)) return { ok:false, error:'El logo no es válido o es muy pesado. Sube una imagen PNG, JPG o WEBP más liviana.' };
    var pay = (src.payment && typeof src.payment === 'object') ? src.payment : {};
    var payment = { cash: pay.cash !== false, transfer: pay.transfer !== false };
    if(!payment.cash && !payment.transfer) return { ok:false, error:'Activa al menos un método de pago (Efectivo o Transferencia).' };
    var rawAccs = Array.isArray(src.accounts) ? src.accounts : [];
    if(rawAccs.length > 8) return { ok:false, error:'Puedes guardar hasta 8 cuentas o llaves.' };
    if(payment.transfer && rawAccs.length === 0) return { ok:false, error:'Agrega al menos una cuenta o llave para activar el pago por transferencia.' };
    var accounts = [];
    var seen = {};
    for(var i = 0; i < rawAccs.length; i++){
      var a = rawAccs[i] || {};
      var bank = settingsText(a.bank, 40);
      var type = settingsText(a.type, 30) || 'Llave';
      var number = settingsText(a.number, 50);
      var holder = settingsText(a.holder, 60);
      var note = settingsText(a.note, 90);
      if(number.length < 3) return { ok:false, error:'La cuenta o llave #' + (i + 1) + ' necesita un número o llave válido (mínimo 3 caracteres).' };
      if(holder.length < 2) return { ok:false, error:'La cuenta o llave #' + (i + 1) + ' necesita el nombre del titular.' };
      var key = number.toLowerCase().replace(/\s+/g, '');
      if(seen[key]) return { ok:false, error:'La cuenta o llave “' + number + '” está repetida. Deja solo una.' };
      seen[key] = true;
      accounts.push({
        id: settingsText(a.id, 40) || settingsAccountId(),
        bank: bank, type: type, number: number, holder: holder, note: note
      });
    }
    var out = { name:name, tagline:tagline, location:location, heroSlogan:heroSlogan, address:address, whatsapp:whatsapp, logo:logo, payment:payment, accounts:accounts };
    try{ localStorage.setItem(SETTINGS_KEY, JSON.stringify(out)); }
    catch(err){ return { ok:false, error:'No se pudo guardar en este navegador (espacio lleno). Prueba con un logo más liviano.' }; }
    var parts = [];
    if(prevSettings.name !== out.name) parts.push('nombre: "' + prevSettings.name + '" → "' + out.name + '"');
    if(prevSettings.tagline !== out.tagline) parts.push('eslogan: "' + out.tagline + '"');
    if(prevSettings.location !== out.location) parts.push('ubicación: "' + out.location + '"');
    if(prevSettings.heroSlogan !== out.heroSlogan) parts.push('frase de portada: "' + out.heroSlogan + '"');
    if(prevSettings.address !== out.address) parts.push('dirección actualizada');
    if(prevSettings.whatsapp !== out.whatsapp) parts.push('WhatsApp de recibos: ' + out.whatsapp);
    if(prevSettings.logo !== out.logo) parts.push(out.logo ? 'logo actualizado' : 'logo original restaurado');
    if(prevSettings.payment.cash !== out.payment.cash || prevSettings.payment.transfer !== out.payment.transfer){
      var methods = [];
      if(out.payment.cash) methods.push('Efectivo');
      if(out.payment.transfer) methods.push('Transferencia');
      parts.push('métodos de pago: ' + (methods.join(' + ') || 'ninguno'));
    }
    if(JSON.stringify(prevSettings.accounts) !== JSON.stringify(out.accounts)){
      parts.push('cuentas/llaves (' + out.accounts.length + '): ' + out.accounts.map(function(a){ return (a.bank ? a.bank + ' ' : '') + a.type + ' ' + a.number; }).join(' | '));
    }
    if(parts.length) auditAdd('negocio', 'Configuración modificada', parts.join('; '), by || 'Administrador');
    notifyState();
    return { ok:true, settings: settingsClone(out) };
  }

  function resetSettings(by){
    try{ localStorage.removeItem(SETTINGS_KEY); }catch(err){}
    auditAdd('negocio', 'Configuración restaurada', 'Marca, logo, métodos de pago y cuentas/llaves volvieron a los valores originales de la demo', by || 'Administrador');
    notifyState();
    return { ok:true };
  }

  // ===== Sonido de aviso (sin archivos externos) =====
  var ac = null;
  function unlockAudio(){
    try{
      var AC = window.AudioContext || window.webkitAudioContext;
      if(!AC) return;
      if(!ac) ac = new AC();
      if(ac.state === 'suspended') ac.resume();
    }catch(err){}
  }
  function beep(times){
    try{
      unlockAudio();
      if(!ac || ac.state !== 'running') return;
      var n = times || 2;
      var t = ac.currentTime + 0.03;
      for(var i = 0; i < n; i++){
        var osc = ac.createOscillator();
        var gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.value = (i % 2 === 0) ? 880 : 1040;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.16, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        osc.connect(gain); gain.connect(ac.destination);
        osc.start(t); osc.stop(t + 0.27);
        t += 0.33;
      }
    }catch(err){}
  }
  document.addEventListener('pointerdown', unlockAudio, { once:true });
  document.addEventListener('keydown', unlockAudio, { once:true });

  // ===== Utilidades =====
  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function money(n){
    var v = Math.round(Number(n) || 0);
    return '$' + v.toLocaleString('es-CO');
  }
  function fmtTime(iso){
    try{
      return new Date(iso).toLocaleTimeString('es-CO', { hour:'2-digit', minute:'2-digit', hour12:true }).replace(/\s+/g, ' ');
    }catch(err){ return ''; }
  }
  function fmtDate(iso){
    try{
      return new Date(iso).toLocaleDateString('es-CO', { day:'2-digit', month:'2-digit', year:'numeric' });
    }catch(err){ return ''; }
  }
  function fmtDateTime(iso){
    return fmtDate(iso) + ' · ' + fmtTime(iso);
  }
  function elapsed(iso){
    var ms = Date.now() - new Date(iso).getTime();
    if(!isFinite(ms) || ms < 0) return 'Ahora';
    var min = Math.floor(ms / 60000);
    if(min < 1) return 'Ahora';
    if(min < 60) return 'hace ' + min + ' min';
    var h = Math.floor(min / 60), m = min % 60;
    return 'hace ' + h + ' h' + (m ? ' ' + m + ' min' : '');
  }
  function statusInfo(status){
    return STATUS[status] || { label: status || '—', cls:'entregado', rank:9 };
  }
  function shortId(id){ return String(id || '').replace(/^RB-/, '#'); }
  function modeLabel(o){
    if(o.mode === 'Mesa') return 'Mesa ' + (o.table || '—');
    if(o.mode === 'Para llevar') return 'Para llevar';
    return 'Domicilio';
  }
  function modeIcon(o){
    if(o.mode === 'Mesa') return '🍽️';
    if(o.mode === 'Para llevar') return '🛍️';
    return '🛵';
  }

  window.RBDemoStore = {
    KEY: KEY,
    STATUS: STATUS,
    ROLE_LABELS: ROLE_LABELS,
    get CATALOG(){ return catGetAll(); },
    CAT_ORDER: CAT_ORDER,
    GROUP_INFO: GROUP_INFO,
    catalogDefaults: function(){ return catClone(DEFAULT_CATALOG); },
    getCatalog: catGetAll,
    getProduct: catGetProduct,
    isDrinkProduct: catIsDrink,
    addProduct: catAdd,
    updateProduct: catUpdate,
    removeProduct: catRemove,
    restoreProduct: catRestore,
    resetCatalog: catReset,
    // configuración del negocio (marca, logo, pagos, cuentas)
    defaultSettings: defaultSettings,
    getSettings: getSettings,
    saveSettings: saveSettings,
    resetSettings: resetSettings,
    // bitácora de cambios (solo agregar; sin borrado desde la app)
    listAudit: listAudit,
    logAudit: auditAdd,
    list: function(){ return orders.slice(); },
    get: get,
    add: add,
    update: update,
    reset: reset,
    resetAll: resetAll,
    // pagos / descuentos
    orderSubtotal: orderSubtotal,
    orderDiscount: orderDiscount,
    orderPayable: orderPayable,
    orderPayments: orderPayments,
    orderPaid: orderPaid,
    orderBalance: orderBalance,
    paymentTotals: paymentTotals,
    purchaseTotals: purchaseTotals,
    getShiftPurchases: getShiftPurchases,
    addPurchase: addPurchase,
    removePurchase: removePurchase,
    subscribe: subscribe,
    subscribeState: subscribeState,
    simulate: simulate,
    // auth
    ensureReady: ensureReady,
    login: login,
    listUsers: listUsers,
    addUser: addUser,
    changeOwnPassword: changeOwnPassword,
    resetPassword: resetPassword,
    setUserActive: setUserActive,
    // turno / caja
    getShift: getShift,
    openShift: openShift,
    listClosures: listClosures,
    addExampleClosures: addExampleClosures,
    removeExampleClosures: removeExampleClosures,
    shiftTotals: shiftTotals,
    closeShift: closeShift,
    inventoryRows: inventoryRows,
    inventoryFamilies: inventoryFamilies,
    listEmails: listEmails,
    listSubscribers: listSubscribers,
    // utilidades
    money: money,
    esc: esc,
    fmtTime: fmtTime,
    fmtDate: fmtDate,
    fmtDateTime: fmtDateTime,
    elapsed: elapsed,
    statusInfo: statusInfo,
    shortId: shortId,
    modeLabel: modeLabel,
    modeIcon: modeIcon,
    beep: beep,
    unlockAudio: unlockAudio
  };
})();
