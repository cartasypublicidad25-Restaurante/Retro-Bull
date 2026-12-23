(function(){
  'use strict';

  // ===== Carta: se lee del catálogo compartido (Administración → Productos) =====
  const STORE = window.RBDemoStore || null;
  const catEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let MENU = { smash:[], rellenas:[], retro:[], extras:[], sodas:[], gaseosas:[] };
  let ALL = {};
  let HERO = [];
  let catalogSig = null;

  function buildTags(it){
    const ingTxt = (it.ingredients || []).join(' ');
    it.tags = {
      pork: /tocineta|chorizo|salchicha/i.test(ingTxt),
      dairy: /queso|crema|leche|mantequilla/i.test(ingTxt),
      spicy: /jalape|chile|picante/i.test(ingTxt),
      share: /compartir/i.test(it.badge || '')
    };
  }

  function rebuildCatalog(){
    const groups = { smash:[], rellenas:[], retro:[], extras:[], sodas:[], gaseosas:[] };
    const all = {};
    let products = [];
    try{ products = STORE && STORE.getCatalog ? STORE.getCatalog() : []; }catch(err){ products = []; }
    products.forEach(src=>{
      const g = groups[src.group] ? src.group : 'extras';
      const it = Object.assign({}, src);
      it.cat = g; // grupo interno de la carta (smash, rellenas, retro, extras, sodas, gaseosas)
      it.ingredients = Array.isArray(src.ingredients) ? src.ingredients.slice() : [];
      it.hero = (g === 'smash' || g === 'rellenas' || g === 'retro') && src.hero !== false;
      it.obs = it.hero;
      it.img = src.img || 'assets/logo.png';
      it.portion = src.portion || '1 persona';
      it.time = src.time || 'Al momento';
      it.pair = src.pair || '';
      if(!it.short) it.short = it.name || '';
      buildTags(it);
      groups[g].push(it);
      all[it.id] = it;
    });
    MENU = groups;
    ALL = all;
    HERO = [...groups.smash, ...groups.rellenas, ...groups.retro].filter(it=>it.hero);
    HERO.forEach((it,i)=>{ it.heroIndex = i; });
    try{ catalogSig = JSON.stringify(products); }catch(err){ catalogSig = ''; }
  }
  rebuildCatalog();

  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  // En la carta del cliente los precios se muestran solo con números (sin el signo $).
  const money = n => Number(n).toLocaleString('es-CO');
  const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = { product:0, cart:{}, notes:{}, guests:{}, groupMode:false, rating:0 };
  const heroEl = $('#hero'), stage = $('#heroStage'), ringScene = $('#ringScene');
  const carousel = $('#dishCarousel'), beltDock = $('#beltDock');
  const ghostA = $('#ghostA'), ghostB = $('#ghostB'), ghostC = $('#ghostC');
  const ghostBtns = $$('.ghost-dish');
  const heroCountry = $('#heroCountry'), heroFlagImg = $('#heroFlagImg'), heroCountryName = $('#heroCountryName');
  const panelFlag = $('#panelFlag'), panelFlagImg = $('#panelFlagImg'), stageFlag = $('#stageFlag');
  const stageDishName = $('#stageDishName'), stageDishText = $('#stageDishText'), stageDishFlag = $('#stageDishFlag');
  const slides = [];

  // ===== Filtros "¿Qué no comes?" =====
  const FILTERS = [
    { id:'no-pork', test: it => !it.tags.pork },
    { id:'no-dairy', test: it => !it.tags.dairy },
    { id:'no-spicy', test: it => !it.tags.spicy },
    { id:'share', test: it => it.tags.share }
  ];
  const activeFilters = new Set();
  let HERO_VIEW = HERO.slice();

  function matchesFilters(it){
    for(const id of activeFilters){
      const f = FILTERS.find(x=>x.id === id);
      if(f && !f.test(it)) return false;
    }
    return true;
  }

  function updateFilterUI(){
    $$('.filter-chip').forEach(btn=>{
      const on = activeFilters.has(btn.dataset.filter);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const clear = $('#filterClear');
    if(clear) clear.hidden = activeFilters.size === 0;
    const status = $('#filterStatus');
    if(status) status.textContent = activeFilters.size
      ? HERO_VIEW.length + ' de ' + HERO.length + ' platos'
      : HERO.length + ' platos';
  }

  function heroEmptyListHtml(){
    const rows = [];
    const extras = MENU.extras.filter(matchesFilters);
    if(extras.length){
      const it = extras[0];
      rows.push('<div class="hero-empty-row"><span>' + esc(it.name) + '<small>' + esc(it.desc) + '</small></span>' +
        '<b>' + money(it.price) + '</b>' +
        '<button class="row-act add-btn" type="button" data-id="' + it.id + '">+ Añadir</button></div>');
    }
    const drinks = [...MENU.sodas, ...MENU.gaseosas].filter(matchesFilters);
    if(drinks.length){
      const prices = drinks.map(d => d.price);
      const min = Math.min.apply(null, prices), max = Math.max.apply(null, prices);
      rows.push('<div class="hero-empty-row"><span>Sodas y gaseosas<small>Sodas de la casa y gaseosas frías</small></span>' +
        '<b>' + (min === max ? money(min) : money(min) + '–' + money(max)) + '</b>' +
        '<a class="row-act" href="#bebidas">Ver bebidas</a></div>');
    }
    if(!rows.length) rows.push('<p class="hero-empty-sub">Escríbenos por WhatsApp y te ayudamos a armar tu pedido.</p>');
    return rows.join('');
  }

  // ===== Utilidades carrito =====
  function getTotals(){
    let count = 0, total = 0;
    Object.keys(state.cart).forEach(id=>{
      const q = state.cart[id];
      if(!q || !ALL[id]) return;
      count += q; total += q * ALL[id].price;
    });
    return { count, total };
  }

  function updateCartUI(bump){
    const { count, total } = getTotals();
    const bag = $('#bagCount');
    bag.textContent = count;
    if(bump){
      bag.classList.remove('bump'); void bag.offsetWidth; bag.classList.add('bump');
    }
    $('#cartBarInfo').textContent = count + ' producto' + (count === 1 ? '' : 's') + ' · ' + money(total);
    $('#cartBar').classList.toggle('show', count > 0);
    $('#cartTotal').textContent = money(total);
  }

  function addToCart(id){
    if(!ALL[id]) return;
    state.cart[id] = (state.cart[id] || 0) + 1;
    updateCartUI(true);
    saveOrder();
  }

  // ===== Guardar el pedido en el dispositivo (si refresca la página no se pierde) =====
  const STORE_KEY = 'retrobull_pedido_v1';
  function saveOrder(){
    try{
      const cart = {}, notes = {}, guests = {};
      Object.keys(state.cart).forEach(id=>{
        if(ALL[id] && state.cart[id] > 0) cart[id] = state.cart[id];
      });
      Object.keys(cart).forEach(id=>{
        if(state.notes[id]) notes[id] = state.notes[id];
        if(state.guests[id]) guests[id] = state.guests[id];
      });
      localStorage.setItem(STORE_KEY, JSON.stringify({ cart, notes, guests, groupMode: !!state.groupMode }));
    }catch(err){}
  }
  function loadOrder(){
    try{
      const raw = localStorage.getItem(STORE_KEY);
      if(!raw) return;
      const data = JSON.parse(raw);
      if(!data || typeof data !== 'object') return;
      Object.keys(data.cart || {}).forEach(id=>{
        const q = Math.floor(Number(data.cart[id]));
        if(ALL[id] && q > 0 && q <= 99) state.cart[id] = q;
      });
      Object.keys(state.cart).forEach(id=>{
        if(typeof (data.notes || {})[id] === 'string') state.notes[id] = data.notes[id].slice(0, 180);
        if(typeof (data.guests || {})[id] === 'string') state.guests[id] = data.guests[id].slice(0, 40);
      });
      state.groupMode = !!data.groupMode;
    }catch(err){}
  }

  let toastTimer;
  function toast(msg){
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(()=>t.classList.remove('show'), 3200);
  }

  function pulseBtn(btn, text, ms){
    if(!btn) return;
    const orig = btn.dataset.orig || btn.textContent;
    btn.dataset.orig = orig;
    btn.textContent = text;
    btn.classList.add('added');
    setTimeout(()=>{ btn.textContent = orig; btn.classList.remove('added'); }, ms || 1300);
  }

  // ===== Portada cinematográfica =====
  function renderHeroView(){
    slides.length = 0;
    carousel.innerHTML = '';
    beltDock.innerHTML = '';
    const stageEl = $('#heroStage'), panelEl = $('.dish-panel'), emptyEl = $('#heroEmpty');
    if(!HERO_VIEW.length){
      stageEl.classList.add('is-empty');
      panelEl.classList.add('is-empty');
      if(emptyEl) emptyEl.hidden = false;
      heroEl.dataset.theme = 'clasica';
      $('#slideNum').textContent = '00';
      $('#slideTotal').textContent = '/ 00';
      if($('#heroEmptyList')) $('#heroEmptyList').innerHTML = heroEmptyListHtml();
      $('#panelTitle').textContent = 'Sin platos principales';
      $('#panelCount').textContent = '0 platos';
      if($('#panelAdd')) $('#panelAdd').disabled = true;
      return;
    }
    stageEl.classList.remove('is-empty');
    panelEl.classList.remove('is-empty');
    if(emptyEl) emptyEl.hidden = true;
    if($('#panelAdd')) $('#panelAdd').disabled = false;

    HERO_VIEW.forEach((p, i)=>{
      const slide = document.createElement('div');
      slide.className = 'dish-slide' + (i === 0 ? ' active' : '') + (p.photo ? ' dish-photo' : '');
      slide.innerHTML = '<div class="dish-float"><img class="dish-img" src="' + catEsc(p.img) + '" alt="' + esc(p.name) + '" draggable="false"></div>';
      carousel.appendChild(slide);
      slides.push(slide);

      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'belt-item' + (i === 0 ? ' active' : '');
      item.setAttribute('aria-label', 'Ver ' + p.name);
      item.innerHTML = '<img src="' + catEsc(p.img) + '" alt="" aria-hidden="true" draggable="false"><span class="belt-name">' + esc(p.short) + '</span>';
      item.addEventListener('click', ()=>{
        const cur = state.product;
        if(i === cur) return;
        setHero(i, i > cur ? 1 : -1, false);
      });
      beltDock.appendChild(item);
    });
    $('#slideTotal').textContent = '/ ' + String(HERO_VIEW.length).padStart(2, '0');
    setHero(0, 1, true);
  }

  function applyFilters(){
    HERO_VIEW = HERO.filter(matchesFilters);
    renderHeroView();
    updateFilterUI();
  }

  function buildHero(){
    HERO_VIEW = HERO.filter(matchesFilters);
    renderHeroView();
    updateFilterUI();
  }

  function runSweep(){
    if(reduceMotion) return;
    const sweep = $('#themeSweep');
    sweep.classList.remove('run'); void sweep.offsetWidth; sweep.classList.add('run');
  }

  function setHero(index, dir, init){
    const total = HERO_VIEW.length;
    if(!total) return;
    index = (index + total) % total;
    const prev = state.product;
    if(!init && index === prev) return;
    const d = dir || (index > prev ? 1 : -1);
    state.product = index;
    const p = HERO_VIEW[index];
    const stageEl = $('#heroStage');
    if(stageEl) stageEl.classList.toggle('single-result', total < 2);

    slides.forEach((el, k)=>{
      el.getAnimations().forEach(a=>a.cancel());
      if(init){
        el.classList.toggle('active', k === index);
        return;
      }
      if(k === prev){
        el.classList.remove('active');
        if(!reduceMotion){
          el.animate([
            {opacity:1, transform:'translateX(0) translateY(0) scale(1) rotate(0deg)', filter:'blur(0)'},
            {opacity:0, transform:'translateX(' + (-d*130) + 'px) translateY(8px) scale(.82) rotate(' + (-d*7) + 'deg)', filter:'blur(12px)'}
          ], {duration:540, easing:'cubic-bezier(.45,0,.25,1)', fill:'both'});
        }
      } else if(k === index){
        el.classList.add('active');
        if(!reduceMotion){
          el.animate([
            {opacity:0, transform:'translateX(' + (d*150) + 'px) translateY(10px) scale(.76) rotate(' + (d*6) + 'deg)', filter:'blur(14px)'},
            {opacity:1, transform:'translateX(0) translateY(0) scale(1) rotate(0deg)', filter:'blur(0)'}
          ], {duration:760, easing:'cubic-bezier(.16,1,.3,1)', fill:'both'});
        }
      } else {
        el.classList.remove('active');
      }
    });

    heroEl.dataset.theme = p.theme;
    if ($('#heroTitle')) $('#heroTitle').innerHTML = p.title;
    if ($('#heroTag')) $('#heroTag').textContent = p.cat;
    if ($('#heroBadge')) $('#heroBadge').textContent = p.badge || p.cat;
    if ($('#heroLead')) $('#heroLead').textContent = p.desc;
    if ($('#heroPrice')) $('#heroPrice').textContent = money(p.price);
    $('#heroWord').textContent = p.big;
    $('#stageCaption').textContent = 'Precio de carta · ' + money(p.price);
    if(stageDishText) stageDishText.textContent = p.name.toUpperCase();
    if(stageDishFlag){
      if(p.country && p.flag){
        stageDishFlag.src = p.flag; stageDishFlag.alt = 'Bandera de ' + p.country; stageDishFlag.hidden = false;
      } else {
        stageDishFlag.hidden = true; stageDishFlag.removeAttribute('src'); stageDishFlag.alt = '';
      }
    }
    if(stageDishName && !init && !reduceMotion){
      stageDishName.getAnimations().forEach(a=>a.cancel());
      stageDishName.animate([
        {opacity:0, transform:'translateX(-50%) translateY(10px) scale(.94)'},
        {opacity:1, transform:'translateX(-50%) translateY(0) scale(1)'}
      ], {duration:520, easing:'cubic-bezier(.16,1,.3,1)', fill:'both'});
    }
    $('#slideNum').textContent = String(index + 1).padStart(2, '0');
    $('#slideTotal').textContent = '/ ' + String(total).padStart(2, '0');

    $('#panelTitle').textContent = p.name;
    $('#panelCount').textContent = p.ingredients.length ? p.ingredients.length + ' ingredientes' : 'Sin ingredientes';
    $('#ingList').innerHTML = p.ingredients.length
      ? p.ingredients.map(ing=>'<span class="ing-chip">' + esc(ing) + '</span>').join('')
      : '<span class="ing-chip">Sin ingredientes registrados</span>';
    $('#panelPrice').textContent = money(p.price);

    // Ficha rápida del plato
    if($('#factPortion')) $('#factPortion').textContent = p.portion || '1 persona';
    const spiceEl = $('#factSpice');
    if(spiceEl){
      spiceEl.textContent = p.tags.spicy ? 'Pica' : 'No pica';
      spiceEl.classList.toggle('hot', !!p.tags.spicy);
    }
    if($('#factTime')) $('#factTime').textContent = p.time || 'Al momento';
    const pair = p.pair && ALL[p.pair] ? ALL[p.pair] : null;
    if($('#factPair')) $('#factPair').textContent = pair ? pair.name + ' · ' + money(pair.price) : 'Bebida fría';
    const pairAdd = $('#pairAdd');
    if(pairAdd){
      pairAdd.hidden = !pair;
      pairAdd.dataset.id = pair ? pair.id : '';
    }
    const allergenLine = $('#allergenLine');
    if(allergenLine){
      const items = [];
      if(p.tags.pork) items.push('<b>cerdo</b>');
      if(p.tags.dairy) items.push('<b>lácteos</b>');
      if(items.length){
        allergenLine.classList.remove('none');
        allergenLine.innerHTML = '<span>Según la carta</span>' + items.join('');
      } else {
        allergenLine.classList.add('none');
        allergenLine.innerHTML = '<span>Según la carta: sin</span><b>cerdo</b><b>lácteos</b>';
      }
    }

    // bandera / país para las rellenas
    if(p.country && p.flag){
      if(heroCountry){
        heroCountry.hidden = false;
        heroFlagImg.src = p.flag; heroFlagImg.alt = 'Bandera de ' + p.country;
        heroCountryName.textContent = p.country;
      }
      panelFlag.classList.add('show');
      panelFlagImg.src = p.flag; panelFlagImg.alt = 'Bandera de ' + p.country;
      stageFlag.src = p.flag; stageFlag.alt = ''; stageFlag.classList.add('show');
    } else {
      if(heroCountry) heroCountry.hidden = true;
      panelFlag.classList.remove('show');
      stageFlag.classList.remove('show');
    }

    $$('.belt-item').forEach((el, k)=>el.classList.toggle('active', k === index));
    const next1 = (index + 1) % total, prev1 = (index + total - 1) % total, next2 = (index + 2) % total;
    ghostA.src = HERO_VIEW[next1].img;
    ghostB.src = HERO_VIEW[prev1].img;
    if(ghostC) ghostC.src = HERO_VIEW[next2].img;
    const ghostTargets = [next1, prev1, next2];
    ghostBtns.forEach((btn, k)=>{
      btn.setAttribute('aria-label', 'Ver ' + HERO_VIEW[ghostTargets[k]].name);
      btn.classList.toggle('photo', !!HERO_VIEW[ghostTargets[k]].photo);
    });
    requestAnimationFrame(()=>{
      const activeBtn = beltDock.querySelector('.belt-item.active');
      if(!activeBtn) return;
      const left = activeBtn.offsetLeft - (beltDock.clientWidth - activeBtn.offsetWidth) / 2;
      beltDock.scrollTo({ left: Math.max(0, left), behavior: (init || reduceMotion) ? 'auto' : 'smooth' });
    });

    const word = $('#heroWord');
    if(!init && !reduceMotion){
      word.getAnimations().forEach(a=>a.cancel());
      word.animate([
        {opacity:0, transform:'translateX(' + (d*70) + 'px) translateY(24px) scale(.92)', filter:'blur(12px)'},
        {opacity:1, transform:'translateX(0) translateY(0) scale(1)', filter:'blur(0)'}
      ], {duration:880, easing:'cubic-bezier(.16,1,.3,1)', fill:'both'});
    }
    if(!init){
      runSweep();
      ringScene.classList.remove('pulse'); void ringScene.offsetWidth; ringScene.classList.add('pulse');
    }
  }

  // ===== Carta / menú =====
  function renderCards(containerId, items, artClass){
    const box = $(containerId);
    if(!box) return;
    box.innerHTML = items.map(it=>{
      const art = it.photo ? 'photo' : artClass;
      return '<article class="menu-card">' +
        '<div class="card-art ' + art + '"><img src="' + catEsc(it.img) + '" alt="' + esc(it.name) + '" loading="lazy" draggable="false"></div>' +
        '<div class="card-body">' +
          '<div class="card-top"><h3>' + esc(it.name) + '</h3><span class="card-price">' + money(it.price) + '</span></div>' +
          (it.badge ? '<span class="card-badge">' + esc(it.badge) + '</span>' : '') +
          (it.desc ? '<p class="card-desc">' + esc(it.desc) + '</p>' : '') +
          '<button class="card-add add-btn" type="button" data-id="' + esc(it.id) + '">+ Añadir al pedido</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function renderDrinks(){
    const box = $('#bebidasWrap');
    if(!box) return;
    const groups = [
      { key:'sodas', title:'Sodas', img:'assets/sodas.webp', alt:'Sodas Retro Bull' },
      { key:'gaseosas', title:'Gaseosas', img:'assets/gaseosas.webp', alt:'Gaseosas Retro Bull' }
    ];
    const html = groups.map(g=>{
      const list = MENU[g.key] || [];
      if(!list.length) return '';
      const prices = list.map(d => d.price);
      const uniq = prices.every(p => p === prices[0]) ? money(prices[0]) : '';
      const headPrice = uniq ? '<span>' + uniq + '</span>' : '';
      const rows = list.map(it=>{
        const thumb = it.img ? '<img class="drink-thumb" src="' + catEsc(it.img) + '" alt="" draggable="false">' : '';
        return '<div class="drink-row">' +
          (thumb ? thumb : '') +
          '<span class="drink-name">' + esc(it.name) + '</span>' +
          '<span class="drink-price">' + money(it.price) + '</span>' +
          '<button class="drink-add add-btn" type="button" data-id="' + esc(it.id) + '" aria-label="Añadir ' + esc(it.name) + '">+</button>' +
        '</div>';
      }).join('');
      return '<article class="drink-group">' +
        '<div class="drink-visual"><img src="' + g.img + '" alt="' + esc(g.alt) + '" loading="lazy" draggable="false"></div>' +
        '<div class="drink-list"><h3>' + g.title + headPrice + '</h3>' + rows + '</div>' +
      '</article>';
    }).join('');
    box.innerHTML = html || '<p class="section-sub">Pronto agregaremos bebidas a la carta.</p>';
  }

  function renderExtras(){
    const box = $('#extrasWrap');
    if(!box) return;
    const list = MENU.extras || [];
    const priceLabel = $('#extrasPriceLabel');
    if(priceLabel) priceLabel.textContent = list.length ? money(Math.min.apply(null, list.map(it => Number(it.price) || 0))) : '';
    if(!list.length){ box.innerHTML = ''; return; }
    box.innerHTML = list.map(it=>{
      return '<article class="extra-card">' +
        '<div class="extra-art"><img src="' + catEsc(it.img) + '" alt="' + esc(it.name) + '" loading="lazy" draggable="false"></div>' +
        '<div class="extra-body">' +
          (it.badge ? '<span class="card-badge">' + esc(it.badge) + '</span>' : '') +
          '<div class="extra-top"><h3>' + esc(it.name) + '</h3><span class="extra-price">' + money(it.price) + '</span></div>' +
          (it.desc ? '<p>' + esc(it.desc) + '</p>' : '') +
          '<button class="card-add add-btn" type="button" data-id="' + esc(it.id) + '">+ Añadir al pedido</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function renderMenu(){
    renderExtras();
    renderDrinks();
  }

  // ===== Cambios de la carta desde Administración (precios, productos, imágenes) =====
  function onCatalogChange(){
    if(!STORE || !STORE.getCatalog) return;
    let sig = '';
    try{ sig = JSON.stringify(STORE.getCatalog()); }catch(err){}
    if(sig === catalogSig) return;
    const curId = HERO_VIEW[state.product] ? HERO_VIEW[state.product].id : '';
    rebuildCatalog();
    Object.keys(state.cart).forEach(id=>{
      if(!ALL[id]){ delete state.cart[id]; delete state.notes[id]; delete state.guests[id]; }
    });
    HERO_VIEW = HERO.filter(matchesFilters);
    renderHeroView();
    const idx = HERO_VIEW.findIndex(x=>x.id === curId);
    if(idx >= 0) setHero(idx, 1, true);
    renderMenu();
    updateFilterUI();
    renderCart();
    updateCartUI(false);
    saveOrder();
    toast('✓ Carta actualizada por administración');
  }

  // ===== Configuración del negocio: marca, logo, métodos de pago y cuentas/llaves =====
  let settingsSig = null;
  function safeSettings(){
    try{ if(STORE && STORE.getSettings) return STORE.getSettings(); }catch(err){}
    return {
      name:'Retro Bull', tagline:'Burger & Grill', location:'Barrio Obrero · Bello',
      heroSlogan:'La smash más rápida de Bello', logo:'',
      payment:{ cash:true, transfer:true },
      accounts:[{ id:'acc-default-1', bank:'', type:'Llave', number:'316 465 7690', holder:'Mario Jerez', note:'' }]
    };
  }
  function copyLabelForType(type){
    return String(type || '').toLowerCase().indexOf('cuenta') >= 0 ? 'Copiar cuenta' : 'Copiar llave';
  }
  function renderBankAccounts(st){
    const box = $('#bankbox');
    if(!box) return;
    const accounts = Array.isArray(st.accounts) ? st.accounts : [];
    const show = !!(st.payment && st.payment.transfer) && accounts.length > 0;
    if(!show){ box.innerHTML = ''; box.hidden = true; return; }
    box.innerHTML = '<div class="bank-title">Pago por transferencia</div><div class="bank-list">' + accounts.map(acc=>{
      const bank = acc.bank ? '<div class="bank-bank">' + esc(acc.bank) + '</div>' : '';
      const dupType = acc.bank && acc.type && String(acc.bank).trim().toLowerCase() === String(acc.type).trim().toLowerCase();
      const type = (acc.type && !dupType) ? '<span class="bank-type">' + esc(acc.type) + '</span>' : '';
      return '<div class="bank-acc">' +
        ((bank || type) ? '<div class="bank-acc-head">' + bank + type + '</div>' : '') +
        '<div class="bank-name">' + esc(String(acc.holder || '').toUpperCase()) + '</div>' +
        '<div class="bank-key">' + esc(acc.number || '') + '</div>' +
        (acc.note ? '<p class="bank-note">' + esc(acc.note) + '</p>' : '') +
        '<button class="bank-copy" type="button" data-bank-copy="' + esc(acc.number || '') + '">' + copyLabelForType(acc.type) + '</button>' +
      '</div>';
    }).join('') + '</div>';
  }
  function renderPaymentMethods(st){
    const sel = $('#pago');
    if(!sel) return;
    const prev = sel.value;
    const opts = [];
    const transferOk = !!(st.payment && st.payment.transfer) && Array.isArray(st.accounts) && st.accounts.length > 0;
    if(transferOk) opts.push({ value:'Transferencia', label:'Transferencia' });
    if(st.payment && st.payment.cash) opts.push({ value:'Efectivo', label:'Efectivo' });
    if(!opts.length) opts.push({ value:'Efectivo', label:'Efectivo' });
    sel.innerHTML = opts.map(o=>'<option value="' + o.value + '">' + o.label + '</option>').join('');
    if(opts.some(o=>o.value === prev)) sel.value = prev;
    renderBankAccounts(st);
  }
  function applyBusinessSettings(){
    const st = safeSettings();
    const sig = JSON.stringify(st);
    if(sig === settingsSig) return;
    settingsSig = sig;
    const logo = st.logo || 'assets/logo.png';
    const logoImg = $('#brandLogo');
    if(logoImg){ logoImg.src = logo; logoImg.alt = st.name + (st.tagline ? ' ' + st.tagline : ''); }
    const logoLink = $('#brandLogoLink');
    if(logoLink) logoLink.setAttribute('aria-label', st.name + ' — inicio');
    const rb = document.querySelector('[data-brand-ribbon]');
    if(rb){
      const parts = String(st.location || '').split('·').map(x=>x.trim()).filter(Boolean);
      const shortCity = parts.length ? parts[parts.length - 1] : '';
      rb.textContent = st.name + (shortCity ? ' · ' + shortCity : '');
    }
    if($('#heroKicker')) $('#heroKicker').textContent = st.location || '';
    if($('#heroSlogan')) $('#heroSlogan').textContent = st.heroSlogan || '';
    if($('#stageBrand')) $('#stageBrand').textContent = (st.name + (st.tagline ? ' · ' + st.tagline : '')).toUpperCase();
    if($('#footerBrand')) $('#footerBrand').textContent = st.name + (st.tagline ? ' · ' + st.tagline : '');
    if($('#cartBrand')) $('#cartBrand').textContent = st.name;
    if($('#promoBrandText')) $('#promoBrandText').textContent = 'Quiero recibir promociones y novedades de ' + st.name + ' por correo.';
    document.title = 'Carta del cliente (DEMO Carta Viva) — ' + st.name;
    const meta = document.querySelector('meta[name="description"]');
    if(meta) meta.setAttribute('content', st.name + (st.tagline ? ', ' + st.tagline : '') + '. ' + (st.heroSlogan || '') + '. Pide por WhatsApp.');
    renderPaymentMethods(st);
    updatePago();
  }

  // ===== Click en añadir (delegación global) =====
  document.addEventListener('click', e=>{
    const btn = e.target.closest('.add-btn');
    if(!btn) return;
    const id = btn.dataset.id;
    if(!ALL[id]) return;
    addToCart(id);
    toast('✓ ' + ALL[id].name + ' en tu pedido 🔥');
    if(btn.classList.contains('card-add')){
      pulseBtn(btn, '✓ Añadido', 1250);
    } else if(btn.classList.contains('drink-add')){
      pulseBtn(btn, '✓', 900);
    }
  });

  // ===== Botones de la portada =====
  function initHeroButtons(){
    if($('#heroAdd')){
      $('#heroAdd').addEventListener('click', ()=>{
        const p = HERO_VIEW[state.product];
        if(!p) return;
        addToCart(p.id);
        toast('✓ ' + p.name + ' en tu pedido 🔥');
        pulseBtn($('#heroAdd'), '✓ Añadido', 1250);
      });
    }
    $('#panelAdd').addEventListener('click', ()=>{
      const p = HERO_VIEW[state.product];
      if(!p) return;
      addToCart(p.id);
      toast('✓ ' + p.name + ' en tu pedido 🔥');
      pulseBtn($('#panelAdd'), '✓ Añadido', 1250);
    });
    $('#prevBtn').addEventListener('click', ()=>setHero(state.product - 1, -1, false));
    $('#nextBtn').addEventListener('click', ()=>setHero(state.product + 1, 1, false));
    ghostBtns.forEach((btn, k)=>{
      btn.addEventListener('click', ()=>{
        const total = HERO_VIEW.length;
        if(total < 2) return;
        const cur = state.product;
        const off = k === 0 ? 1 : (k === 1 ? -1 : 2);
        const target = (cur + off + total) % total;
        setHero(target, off === -1 ? -1 : 1, false);
      });
    });

    // Filtros "¿Qué no comes?"
    $$('.filter-chip').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        const id = btn.dataset.filter;
        if(!id) return;
        if(activeFilters.has(id)) activeFilters.delete(id); else activeFilters.add(id);
        applyFilters();
      });
    });
    const filterClear = $('#filterClear');
    if(filterClear){
      filterClear.addEventListener('click', ()=>{ activeFilters.clear(); applyFilters(); });
    }
    document.addEventListener('click', e=>{
      const clearBtn = e.target.closest('[data-clear-filters]');
      if(!clearBtn) return;
      activeFilters.clear();
      applyFilters();
    });

    // Botón "+" de la bebida sugerida en la ficha del plato
    const pairAdd = $('#pairAdd');
    if(pairAdd){
      pairAdd.addEventListener('click', ()=>{
        const p = HERO_VIEW[state.product];
        if(!p || !p.pair || !ALL[p.pair]) return;
        const drink = ALL[p.pair];
        addToCart(drink.id);
        toast('✓ ' + drink.name + ' en tu pedido 🔥');
        pulseBtn(pairAdd, '✓', 900);
      });
    }

    // navegación de la cabecera: La carta / Rellenas / Retro
    $$('.nav-links a[data-group]').forEach(link=>{
      link.addEventListener('click', e=>{
        e.preventDefault();
        if(activeFilters.size){ activeFilters.clear(); HERO_VIEW = HERO.slice(); renderHeroView(); updateFilterUI(); }
        const group = link.dataset.group;
        const pool = HERO_VIEW.filter(x => x.cat === group);
        if(pool.length){
          const curId = HERO_VIEW[state.product] ? HERO_VIEW[state.product].id : '';
          const pos = pool.findIndex(x => x.id === curId);
          const next = pool[(pos + 1 + pool.length) % pool.length];
          const target = HERO_VIEW.findIndex(x => x.id === next.id);
          if(target >= 0) setHero(target, 1, false);
        }
        heroEl.scrollIntoView({behavior: reduceMotion ? 'auto' : 'smooth', block: 'start'});
      });
    });
    const navCarta = document.querySelector('.nav-links a[data-nav="carta"]');
    if(navCarta){
      navCarta.addEventListener('click', e=>{
        e.preventDefault();
        heroEl.scrollIntoView({behavior: reduceMotion ? 'auto' : 'smooth', block: 'start'});
      });
    }

    const hint = $('#stageHint');
    if(hint){
      if(window.matchMedia('(pointer: coarse)').matches) hint.classList.add('touch');
      hint.addEventListener('click', ()=>setHero(state.product + 1, 1, false));
    }

    let lastX = null, accumX = 0, lastSwitch = 0;
    const SWITCH_THRESHOLD = 125, SWITCH_COOLDOWN = 420;

    stage.addEventListener('pointermove', e=>{
      const r = stage.getBoundingClientRect();
      const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - .5) * 2));
      const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - .5) * 2));
      stage.style.setProperty('--rx', nx.toFixed(3));
      stage.style.setProperty('--ry', ny.toFixed(3));
      if(e.pointerType && e.pointerType !== 'mouse') return;
      if(e.target.closest && e.target.closest('.stage-controls, .belt-dock, .ghost-dishes, .swipe-hint')) { lastX = e.clientX; accumX = 0; return; }
      if(lastX !== null) accumX += e.clientX - lastX;
      lastX = e.clientX;
      const now = performance.now();
      if(Math.abs(accumX) >= SWITCH_THRESHOLD && now - lastSwitch > SWITCH_COOLDOWN){
        const dir = accumX > 0 ? 1 : -1;
        setHero(state.product + dir, dir, false);
        accumX = 0; lastSwitch = now;
      }
    });
    stage.addEventListener('pointerleave', ()=>{
      lastX = null; accumX = 0;
      stage.style.setProperty('--rx', '0');
      stage.style.setProperty('--ry', '0');
    });

    let touchX = null, touchY = null;
    stage.addEventListener('pointerdown', e=>{
      if(e.target.closest && e.target.closest('.belt-dock, .stage-controls, .ghost-dishes, .swipe-hint')) return;
      if(e.pointerType === 'touch'){ touchX = e.clientX; touchY = e.clientY; }
    });
    stage.addEventListener('pointerup', e=>{
      if(e.pointerType !== 'touch' || touchX === null) return;
      const dx = e.clientX - touchX, dy = e.clientY - touchY;
      touchX = touchY = null;
      if(Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)){
        const dir = dx < 0 ? 1 : -1;
        setHero(state.product + dir, dir, false);
      }
    });
    stage.addEventListener('pointercancel', ()=>{ touchX = touchY = null; });
  }

  // ===== Carrito / pedido =====
  const overlay = $('#cartOverlay');
  const panel = $('.cart-panel');

  function renderCart(){
    const ids = Object.keys(state.cart).filter(id=>state.cart[id] > 0 && ALL[id]);
    const lines = $('#cartLines');
    let html = '';
    if(!ids.length){
      html = '<p class="cart-empty">Tu pedido está vacío. Elige un antojo de la carta y vuelve aquí. 🔥</p>';
    } else {
      html = ids.map(id=>{
        const it = ALL[id], q = state.cart[id];
        const guestInput = state.groupMode
          ? '<label class="line-field"><span>Para</span><input class="obs guest" data-id="' + id + '" placeholder="¿Para quién? (ej. Ana)" value="' + esc(state.guests[id] || '') + '"></label>'
          : '';
        const obsInput = it.obs
          ? '<label class="line-field"><span>Nota</span><input class="obs" data-id="' + id + '" placeholder="Sin pepinillo, sin cebolla…" value="' + esc(state.notes[id] || '') + '"></label>'
          : '';
        return '<div class="cart-item" data-id="' + id + '">' +
          '<div class="cart-item-top">' +
            '<span class="name">' + esc(it.name) + '</span>' +
            '<span class="qty"><button type="button" data-act="minus" data-id="' + id + '" aria-label="Quitar uno">−</button><span>' + q + '</span><button type="button" data-act="plus" data-id="' + id + '" aria-label="Agregar uno">+</button></span>' +
            '<b class="cart-line-total">' + money(q * it.price) + '</b>' +
          '</div>' + guestInput + obsInput +
        '</div>';
      }).join('');

      const hasBurger = ids.some(id => ALL[id] && (ALL[id].cat === 'smash' || ALL[id].cat === 'rellenas'));
      const papas = ALL['porcion-papas'];
      if(hasBurger && papas && !state.cart['porcion-papas']){
        html += '<div class="upsell">' +
          '<span>🍟 ¿Agrandamos tu pedido? Súmale una <b>' + esc(papas.name.toLowerCase()) + '</b> a tu hamburguesa.</span>' +
          '<b>' + money(papas.price) + '</b>' +
          '<button type="button" data-act="add" data-id="porcion-papas">+ Agregar</button>' +
        '</div>';
      }
      const hasDrink = ids.some(id => ALL[id] && (ALL[id].cat === 'sodas' || ALL[id].cat === 'gaseosas'));
      const soda1 = ALL['soda-cherry'], soda2 = ALL['soda-mango'];
      const isSodaPair = p => p && (p.cat === 'sodas' || p.cat === 'gaseosas');
      if(hasBurger && !hasDrink && isSodaPair(soda1) && isSodaPair(soda2)){
        html += '<div class="upsell upsell-drink">' +
          '<span>🥤 ¿Y para tomar? Súmale una <b>soda de la casa</b> a tu pedido.</span>' +
          '<div class="upsell-actions">' +
            '<button type="button" data-act="add" data-id="soda-cherry">+ ' + esc(soda1.name) + ' · ' + money(soda1.price) + '</button>' +
            '<button type="button" data-act="add" data-id="soda-mango">+ ' + esc(soda2.name) + ' · ' + money(soda2.price) + '</button>' +
          '</div>' +
        '</div>';
      }
    }
    lines.innerHTML = html;
    const { total } = getTotals();
    $('#cartTotal').textContent = money(total);
    $('#sendOrder').disabled = !ids.length;
    $('#cartBarInfo').textContent = getTotals().count + ' producto' + (getTotals().count === 1 ? '' : 's') + ' · ' + money(total);
  }

  function updateModeFields(){
    const checked = document.querySelector('input[name="mode"]:checked');
    const mode = checked ? checked.value : 'Mesa';
    const map = { 'Mesa':'f-mesa', 'Para llevar':'f-llevar', 'Domicilio':'f-dom' };
    ['f-mesa','f-llevar','f-dom'].forEach(id=>$('#' + id).classList.toggle('show', map[mode] === id));
  }

  function openCart(){
    const groupToggle = $('#groupMode');
    if(groupToggle) groupToggle.checked = !!state.groupMode;
    renderCart();
    overlay.classList.add('show');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('no-scroll');
    updateModeFields();
    updatePago();
  }

  function closeCart(){
    overlay.classList.remove('show');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('no-scroll');
  }

  function updatePago(){
    const sel = $('#pago');
    const v = sel ? sel.value : '';
    const st = safeSettings();
    const show = v === 'Transferencia' && !!(st.payment && st.payment.transfer) && Array.isArray(st.accounts) && st.accounts.length > 0;
    const box = $('#bankbox');
    if(box){ box.style.display = show ? 'block' : 'none'; box.hidden = !show; }
  }

  function initCart(){
    $('#headCart').addEventListener('click', openCart);
    $('#cartBar').addEventListener('click', openCart);
    $('#cartClose').addEventListener('click', closeCart);
    overlay.addEventListener('click', e=>{ if(e.target === overlay) closeCart(); });
    document.addEventListener('keydown', e=>{ if(e.key === 'Escape' && overlay.classList.contains('show')) closeCart(); });

    $$('input[name="mode"]').forEach(r=>r.addEventListener('change', updateModeFields));
    $('#pago').addEventListener('change', updatePago);

    $('#cartLines').addEventListener('click', e=>{
      const b = e.target.closest('button[data-act]');
      if(!b) return;
      const id = b.dataset.id;
      if(!ALL[id]) return;
      if(b.dataset.act === 'add'){
        addToCart(id);
        renderCart();
        toast('✓ ' + ALL[id].name + ' en tu pedido 🔥');
        return;
      }
      if(!state.cart[id]) return;
      if(b.dataset.act === 'plus'){
        state.cart[id]++;
      } else {
        state.cart[id]--;
        if(state.cart[id] <= 0){ delete state.cart[id]; delete state.notes[id]; delete state.guests[id]; }
      }
      updateCartUI(true);
      renderCart();
      saveOrder();
    });

    $('#cartLines').addEventListener('input', e=>{
      if(e.target.classList.contains('guest')){
        state.guests[e.target.dataset.id] = e.target.value;
        saveOrder();
        return;
      }
      if(e.target.classList.contains('obs')){
        state.notes[e.target.dataset.id] = e.target.value;
        saveOrder();
      }
    });

    const groupToggle = $('#groupMode');
    if(groupToggle){
      groupToggle.addEventListener('change', ()=>{
        state.groupMode = groupToggle.checked;
        renderCart();
        saveOrder();
      });
    }

    const bankBoxEl = $('#bankbox');
    if(bankBoxEl){
      bankBoxEl.addEventListener('click', e=>{
        const btn = e.target.closest('[data-bank-copy]');
        if(!btn) return;
        const value = String(btn.dataset.bankCopy || '').replace(/\s+/g, '');
        const orig = btn.dataset.orig || btn.textContent;
        btn.dataset.orig = orig;
        const done = ()=>{ btn.textContent = '✓ Copiado'; setTimeout(()=>{ btn.textContent = orig; }, 1700); };
        if(navigator.clipboard && navigator.clipboard.writeText){
          navigator.clipboard.writeText(value).then(done).catch(()=>{ fallbackCopy(value); done(); });
        } else {
          fallbackCopy(value); done();
        }
      });
    }

    $('#sendOrder').addEventListener('click', ()=>{
      const ids = Object.keys(state.cart).filter(id=>state.cart[id] > 0 && ALL[id]);
      if(!ids.length){ toast('Agrega algo rico a tu pedido primero.'); return; }

      const mode = document.querySelector('input[name="mode"]:checked').value;
      let extra = '';
      if(mode === 'Mesa'){
        const mesa = $('#mesa').value.trim();
        if(!mesa){ toast('Escribe el número de mesa.'); $('#mesa').focus(); return; }
        extra = 'Mesa: ' + mesa;
      } else if(mode === 'Para llevar'){
        const nombre = $('#nombre').value.trim();
        if(!nombre){ toast('Escribe tu nombre para el pedido.'); $('#nombre').focus(); return; }
        extra = 'Para llevar · Nombre: ' + nombre;
      } else {
        const dir = $('#dir').value.trim(), tel = $('#tel').value.trim(), ref = $('#ref').value.trim();
        if(!dir){ toast('Escribe la dirección y el barrio.'); $('#dir').focus(); return; }
        if(!tel){ toast('Escribe tu teléfono / WhatsApp.'); $('#tel').focus(); return; }
        extra = 'Domicilio: ' + dir + ' | Tel: ' + tel + (ref ? ' | Ref: ' + ref : '');
      }
      const contacto = $('#contacto').value.trim();
      if(!contacto){ toast('Escribe tu nombre para confirmar el pedido.'); $('#contacto').focus(); return; }
      const emailInput = $('#email');
      const email = emailInput ? emailInput.value.trim().toLowerCase() : '';
      const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
      if(!emailOk){
        toast('Escribe un correo electrónico válido para avisarte cuando tu pedido esté listo.');
        if(emailInput) emailInput.focus();
        return;
      }
      const promoOptIn = !!($('#promoOptIn') && $('#promoOptIn').checked);
      const pagoSel = $('#pago');
      const paymentMethod = pagoSel && pagoSel.value ? pagoSel.value : '';
      if(!paymentMethod){ toast('El negocio no tiene métodos de pago activos.'); return; }

      let txt = '*NUEVO PEDIDO — ' + safeSettings().name.toUpperCase() + '*\n' + mode + ' · ' + extra + '\n\n';
      let total = 0;
      ids.forEach(id=>{
        const p = ALL[id], q = state.cart[id];
        total += q * p.price;
        const guest = state.groupMode ? (state.guests[id] || '').trim() : '';
        const obs = (state.notes[id] || '').trim();
        txt += '- ' + q + 'x ' + p.name + ' — ' + money(q * p.price) +
          (guest ? ' (Para: ' + guest + ')' : '') +
          (obs ? ' (Obs: ' + obs + ')' : '') + '\n';
      });
      txt += '\n*TOTAL: ' + money(total) + '*\nPago: ' + paymentMethod + '\nContacto: ' + contacto + '\nCorreo: ' + email + (promoOptIn ? ' (acepta promociones)' : '') + '\n\nConfirmo mi pedido y el pago.';

      const url = 'https://wa.me/573126357425?text=' + encodeURIComponent(txt);
      const isDemo = !!(window.RBDemo && typeof window.RBDemo.pushOrder === 'function');
      let orderId = '';
      if(isDemo){
        const items = ids.map(id=>{
          const p = ALL[id], q = state.cart[id];
          return {
            id: id, name: p.name, qty: q, price: p.price, lineTotal: q * p.price,
            guest: state.groupMode ? (state.guests[id] || '').trim() : '',
            note: (state.notes[id] || '').trim()
          };
        });
        orderId = window.RBDemo.pushOrder({
          mode: mode,
          table: mode === 'Mesa' ? $('#mesa').value.trim() : '',
          customer: mode === 'Para llevar' ? $('#nombre').value.trim() : '',
          address: mode === 'Domicilio' ? $('#dir').value.trim() : '',
          phone: mode === 'Domicilio' ? $('#tel').value.trim() : '',
          ref: mode === 'Domicilio' ? $('#ref').value.trim() : '',
          contact: contacto,
          email: email,
          promoOptIn: promoOptIn,
          payment: paymentMethod,
          groupMode: !!state.groupMode,
          items: items,
          total: total,
          waText: txt
        });
      }
      const win = isDemo ? { focus:function(){} } : window.open(url, '_blank');
      const done = $('#done'), fb = $('#waFallback'), btn = $('#sendOrder');
      fb.href = url; if(!isDemo) fb.classList.add('show');
      done.textContent = isDemo
        ? 'Pedido ' + orderId + ' enviado ✓ (demo).'
        : 'Se abrió WhatsApp con tu pedido. Envíalo para confirmar. 🔥';
      done.classList.add('show');
      btn.disabled = true; btn.textContent = 'Pedido enviado ✓';

      if(!win){
        done.textContent = 'No se abrió WhatsApp automáticamente. Toca el enlace de abajo para enviar tu pedido.';
        setTimeout(()=>{ btn.disabled = false; btn.textContent = 'Enviar pedido (DEMO)'; }, 2600);
        return;
      }
      setTimeout(()=>{
        closeCart();
        state.cart = {}; state.notes = {}; state.guests = {}; state.groupMode = false;
        const gt = $('#groupMode');
        if(gt) gt.checked = false;
        saveOrder();
        updateCartUI(true);
        renderCart();
        done.classList.remove('show'); fb.classList.remove('show');
        btn.disabled = false; btn.textContent = 'Enviar pedido (DEMO)';
        $('#mesa').value = ''; $('#nombre').value = ''; $('#dir').value = ''; $('#tel').value = ''; $('#ref').value = ''; $('#contacto').value = ''; if($('#email')) $('#email').value = ''; if($('#promoOptIn')) $('#promoOptIn').checked = false;
      }, 3200);
    });
  }

  function fallbackCopy(text){
    try{
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    }catch(err){}
  }

  // ===== Calificación =====
  function initRating(){
    $('#stars').addEventListener('click', e=>{
      const b = e.target.closest('button[data-star]');
      if(!b) return;
      state.rating = Number(b.dataset.star);
      $$('#stars button').forEach(x=>x.classList.toggle('on', Number(x.dataset.star) <= state.rating));
    });
    $('#sendRate').addEventListener('click', ()=>{
      if(!state.rating){ toast('Elige de 1 a 5 estrellas, por favor.'); return; }
      const comment = $('#rateComment').value.trim() || 'Sin comentario';
      const txt = '*CALIFICACIÓN DEL SERVICIO — ' + safeSettings().name.toUpperCase() + '*\n' + state.rating + '/5 estrellas\n' + comment + '\n\nFecha: ' + new Date().toLocaleString('es-CO');
      window.open('https://wa.me/573173206279?text=' + encodeURIComponent(txt), '_blank');
      $('#rateDone').classList.add('show');
      toast('¡Gracias por tu opinión! 💛');
    });
  }

  // ===== Cinta de platos (movimiento por JS para que funcione igual en celular) =====
  function initTicker(){
    const track = document.querySelector('.ticker-track');
    if(!track) return;
    const group = track.querySelector('.ticker-group');
    if(!group) return;
    let x = 0, half = 0, last = performance.now();
    const measure = ()=>{ half = group.getBoundingClientRect().width; };
    measure();
    if(document.fonts && document.fonts.ready) document.fonts.ready.then(measure).catch(()=>{});
    window.addEventListener('resize', measure, {passive:true});
    window.addEventListener('load', measure);
    const speed = 70; // px por segundo
    function frame(now){
      const dt = Math.min((now - last) / 1000, .05);
      last = now;
      if(half > 0){
        x -= speed * dt;
        if(-x >= half) x += half;
        track.style.transform = 'translate3d(' + x.toFixed(2) + 'px,0,0)';
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ===== Flecha para subir al principio =====
  function initToTop(){
    const btn = $('#toTop');
    if(!btn) return;
    const onScroll = ()=>btn.classList.toggle('show', window.scrollY > 420);
    window.addEventListener('scroll', onScroll, {passive:true});
    btn.addEventListener('click', ()=>window.scrollTo({top:0, behavior: reduceMotion ? 'auto' : 'smooth'}));
    onScroll();
  }

  // ===== Inicio =====
  function init(){
    loadOrder();
    applyBusinessSettings();
    buildHero();
    renderMenu();
    initHeroButtons();
    initCart();
    initRating();
    initToTop();
    initTicker();
    const gt = $('#groupMode');
    if(gt) gt.checked = !!state.groupMode;
    updateCartUI(false);
    renderCart();
    updateModeFields();
    updatePago();
    $('#year').textContent = new Date().getFullYear();
    if(STORE && STORE.subscribeState) STORE.subscribeState(function(){ onCatalogChange(); applyBusinessSettings(); });
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
