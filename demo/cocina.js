/* Retro Bull · Cocina — DEMO LOCAL (sin servidor) */
(function(){
  'use strict';

  var S = window.RBDemoStore;
  if(!S){ console.error('RBDemoStore no cargó'); return; }
  var esc = S.esc;
  var $ = function(sel){ return document.querySelector(sel); };

  var latest = [];
  var prevCocina = new Set();
  var firstLoad = true;
  var alertTimer = null;

  function setText(id, val){
    var el = document.getElementById(id);
    if(el) el.textContent = val;
  }
  function brandInfo(){
    try{ if(S.getSettings) return S.getSettings(); }catch(err){}
    return { name:'Retro Bull', logo:'' };
  }
  function applyBusinessSettings(){
    var st = brandInfo();
    var img = document.querySelector('.topbar .brand img');
    if(img){ img.src = st.logo || 'assets/logo.png'; img.alt = st.name; }
    var brand = document.querySelector('.topbar .brand');
    if(brand) brand.setAttribute('aria-label', st.name + ' · Cocina');
  }

  function showAlert(text){
    var el = $('#kitchenAlert');
    if(!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(alertTimer);
    alertTimer = setTimeout(function(){ el.classList.remove('show'); }, 4200);
  }

  function isDrinkItem(it){
    var id = String(it && it.id || '');
    if(S.isDrinkProduct) return S.isDrinkProduct(id);
    var cat = S.CATALOG;
    for(var i = 0; i < cat.length; i++){
      if(cat[i].id === id) return cat[i].cat === 'Sodas' || cat[i].cat === 'Gaseosas';
    }
    return /^(soda|gas)-/.test(id);
  }

  function sameLocalDay(iso, ref){
    try{
      var d = new Date(iso); if(!isFinite(d.getTime())) return false;
      return d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth() && d.getDate() === ref.getDate();
    }catch(err){ return false; }
  }

  function foodItemsHtml(items, inline){
    return (items || []).map(function(it){
      var tags = [];
      if(it.guest) tags.push('Para: ' + esc(it.guest));
      if(it.note) tags.push('⚠ ' + esc(it.note));
      if(inline){
        return '<div class="kout-item"><b>' + esc(it.qty) + '×</b> ' + esc(it.name) +
          (tags.length ? ' <span class="kout-tags">(' + tags.join(' · ') + ')</span>' : '') + '</div>';
      }
      return '<div class="k-item">' +
        '<span class="k-qty">' + esc(it.qty) + '×</span>' +
        '<div><div class="k-name">' + esc(it.name) + '</div>' +
        (tags.length ? '<div class="k-tags">' + (it.guest ? '<span class="k-tag guest">Para: ' + esc(it.guest) + '</span>' : '') + (it.note ? '<span class="k-tag note">⚠ ' + esc(it.note) + '</span>' : '') + '</div>' : '') +
        '</div>' +
      '</div>';
    }).join('');
  }

  function outCardHtml(o){
    var allItems = o.items || [];
    var foods = allItems.filter(function(it){ return !isDrinkItem(it); });
    var hiddenDrinks = allItems.length - foods.length;
    var delivered = o.status === 'entregado';
    var readyAt = o.kitchenReadyAt || (o.status === 'listo' ? (o.updatedAt || o.createdAt) : '');
    var times = [];
    if(readyAt) times.push('Listo: ' + S.fmtDateTime(readyAt));
    if(delivered && o.deliveredAt) times.push('Entregado: ' + S.fmtDateTime(o.deliveredAt));
    else if(delivered) times.push('Entregado');
    var items = foods.length ? foodItemsHtml(foods, true) : '<div class="kout-item kmeta">Solo bebidas · sin alimentos para cocina</div>';
    return '<article class="kout-card' + (delivered ? ' is-delivered' : '') + '" data-id="' + esc(o.id) + '">' +
      '<div class="kout-head">' +
        '<div class="kout-code-wrap"><span class="kout-code">' + esc(S.shortId(o.id)) + '</span><span class="kout-mode">' + S.modeIcon(o) + ' ' + esc(S.modeLabel(o)) + '</span></div>' +
        (delivered ? '<span class="status-pill entregado">Entregado</span>' : '<span class="status-pill listo">Listo</span>') +
      '</div>' +
      '<div class="kout-time">' + esc(times.join(' · ')) + '</div>' +
      '<div class="kout-items">' + items + '</div>' +
      (hiddenDrinks > 0 ? '<div class="kmeta">Cocina solo alimentos · ' + hiddenDrinks + ' bebida' + (hiddenDrinks === 1 ? '' : 's') + ' no incluida' + (hiddenDrinks === 1 ? '' : 's') + '.</div>' : '') +
    '</article>';
  }

  function kcardHtml(o){
    var st = S.statusInfo(o.status);
    var allItems = o.items || [];
    var foods = allItems.filter(function(it){ return !isDrinkItem(it); });
    var hiddenDrinks = allItems.length - foods.length;
    var items = foods.map(function(it){
      var tags = '';
      if(it.guest) tags += '<span class="k-tag guest">Para: ' + esc(it.guest) + '</span>';
      if(it.note) tags += '<span class="k-tag note">⚠ ' + esc(it.note) + '</span>';
      return '<div class="k-item">' +
        '<span class="k-qty">' + esc(it.qty) + '×</span>' +
        '<div><div class="k-name">' + esc(it.name) + '</div>' +
        (tags ? '<div class="k-tags">' + tags + '</div>' : '') +
        '</div>' +
      '</div>';
    }).join('');
    if(!items) items = '<div class="kmeta">Solo bebidas: no hay alimentos para preparar en cocina.</div>';
    var drinksNote = hiddenDrinks > 0 ? '<div class="kmeta">Cocina solo ve alimentos · ' + hiddenDrinks + ' bebida' + (hiddenDrinks === 1 ? '' : 's') + ' no incluida' + (hiddenDrinks === 1 ? '' : 's') + '.</div>' : '';

    var action = (o.status === 'listo')
      ? '<button type="button" class="btn btn-ghost btn-sm" data-act="volver" data-id="' + esc(o.id) + '">↩ Volver a cocina</button>'
      : '<button type="button" class="btn btn-green btn-sm" data-act="listo" data-id="' + esc(o.id) + '">✓ Marcar listo</button>';

    return '<article class="kcard is-' + st.cls + '" data-id="' + esc(o.id) + '">' +
      '<div class="kcard-head">' +
        '<div>' +
          '<div class="kcard-code">' + esc(S.shortId(o.id)) + '</div>' +
          '<div class="kcard-mode">' + S.modeIcon(o) + ' ' + esc(S.modeLabel(o)) + '</div>' +
          '<div class="kcard-time">' + esc(S.fmtDateTime(o.createdAt)) + ' · ' + esc(S.elapsed(o.createdAt)) + '</div>' +
          (o.status === 'listo' && o.kitchenReadyAt ? '<div class="kcard-time ready">Listo: ' + esc(S.fmtDateTime(o.kitchenReadyAt)) + '</div>' : '') +
        '</div>' +
        '<span class="status-pill ' + st.cls + '">' + esc(st.label) + '</span>' +
      '</div>' +
      '<div class="kcard-items">' + items + '</div>' + drinksNote +
      '<div class="kcard-foot">' + action + '</div>' +
    '</article>';
  }

  function render(list){
    latest = list;
    var cocina = list.filter(function(o){ return o.status === 'cocina'; })
      .sort(function(a, b){ return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(); });
    var listos = list.filter(function(o){ return o.status === 'listo'; })
      .sort(function(a, b){ return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime(); });

    setText('countCocina', cocina.length);
    setText('countListos', listos.length);

    var pendingEl = $('#pendingCards'), readyEl = $('#readyCards');
    if(pendingEl){
      pendingEl.innerHTML = cocina.length
        ? cocina.map(kcardHtml).join('')
        : '<div class="kempty"><b>No hay comandas en cocina</b>Cuando en Caja acepten un pedido y pulsen “Enviar a cocina”, aparecerá aquí automáticamente.</div>';
    }
    if(readyEl){
      readyEl.innerHTML = listos.length
        ? listos.map(kcardHtml).join('')
        : '<div class="kempty"><b>Aún no hay pedidos listos</b>Cuando marques “Listo” una comanda, quedará aquí para que Caja lo entregue.</div>';
    }
    var now = new Date();
    var salieron = list.filter(function(o){
      if(o.status !== 'listo' && o.status !== 'entregado') return false;
      var ref = o.kitchenReadyAt || (o.status === 'listo' ? (o.updatedAt || o.createdAt) : (o.deliveredAt || o.updatedAt));
      return !!ref && sameLocalDay(ref, now);
    }).sort(function(a, b){
      var ta = new Date(a.kitchenReadyAt || a.deliveredAt || a.updatedAt || a.createdAt).getTime();
      var tb = new Date(b.kitchenReadyAt || b.deliveredAt || b.updatedAt || b.createdAt).getTime();
      return tb - ta;
    });
    setText('countSalieron', salieron.length);
    var outEl = $('#outCards');
    if(outEl){
      outEl.innerHTML = salieron.length
        ? salieron.map(outCardHtml).join('')
        : '<div class="kempty"><b>Aún no hay platos salidos hoy</b>Cuando marques una comanda como “Listo”, quedará aquí con la hora para consultarla después.</div>';
    }
    document.title = (cocina.length ? '(' + cocina.length + ') Comandas · ' : '') + 'Cocina — ' + brandInfo().name + ' (DEMO)';
  }

  function updateClock(){
    var el = $('#clock');
    if(!el) return;
    try{
      el.textContent = new Date().toLocaleTimeString('es-CO', { hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:true }).replace(/\s+/g, ' ');
    }catch(err){}
  }

  function init(){
    updateClock();
    setInterval(updateClock, 1000);
    setInterval(function(){ if(latest) render(latest); }, 30000);

    var grid = $('.kitchen-grid');
    if(grid){
      grid.addEventListener('click', function(e){
        var btn = e.target.closest('button[data-act]');
        if(!btn) return;
        var id = btn.dataset.id, act = btn.dataset.act;
        if(!id || !S.get(id)) return;
        if(act === 'listo') S.update(id, { status:'listo', kitchenReadyAt: new Date().toISOString(), kitchenReadyBy: 'Cocina' });
        else if(act === 'volver') S.update(id, { status:'cocina', kitchenReadyAt:'', kitchenReadyBy:'', kitchenReturnedAt: new Date().toISOString() });
      });
    }

    applyBusinessSettings();
    S.subscribeState(function(){ applyBusinessSettings(); render(latest); });
    S.subscribe(function(list){
      var cocinaNow = new Set(list.filter(function(o){ return o.status === 'cocina'; }).map(function(o){ return o.id; }));
      var nuevas = [];
      cocinaNow.forEach(function(id){ if(!prevCocina.has(id)) nuevas.push(id); });
      prevCocina = cocinaNow;
      render(list);
      if(!firstLoad && nuevas.length){
        S.beep(2);
        var o = S.get(nuevas[0]);
        if(o) showAlert('🔥 Nueva comanda ' + S.shortId(o.id) + ' · ' + S.modeLabel(o));
      }
      firstLoad = false;
    });
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
