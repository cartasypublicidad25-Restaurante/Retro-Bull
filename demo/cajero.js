/* Retro Bull · Caja — DEMO LOCAL (sin servidor)
   Incluye: login usuario/clave, base de caja, turno, efectivo acumulado,
   cierre de caja, inventario/ventas por producto, usuarios y claves, impresión. */
(function(){
  'use strict';

  var S = window.RBDemoStore;
  if(!S){ console.error('RBDemoStore no cargó'); return; }
  var esc = S.esc, money = S.money;
  var $ = function(sel){ return document.querySelector(sel); };
  var $$ = function(sel){ return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  var AUTH_KEY = 'rb_caja_auth_v2';
  var FILTERS = [
    { id:'todos', label:'Todos' },
    { id:'nuevo', label:'Nuevos' },
    { id:'aceptado', label:'Aceptados' },
    { id:'cocina', label:'En cocina' },
    { id:'listo', label:'Listos' },
    { id:'entregado', label:'Entregados' }
  ];
  var TICKET_HINT = 'Abre el diálogo de impresión del navegador. Elige cualquier impresora instalada en el computador (térmica, USB, red o Bluetooth) o “Guardar como PDF”.';
  var DOC_HINT = 'Abre el diálogo de impresión del navegador. Elige cualquier impresora instalada (hoja normal o térmica) o “Guardar como PDF”.';

  var currentUser = null;
  var currentShift = null;
  var currentFilter = 'todos';
  var latestOrders = [];
  var knownIds = new Set();
  var firstLoad = true;
  var alertTimer = null;
  var resetArmed = false, resetTimer = null;
  var closeCtx = null;
  var payState = null;
  var invoicesCtx = [];
  var reportState = { mode: 'day', anchor: new Date(), calMonth: null, pickerYear: null };
  var knownEmailIds = new Set();
  var productForm = { editingId:null, isCustom:false, imageData:'' };
  var productDeleteArmed = false, productDeleteTimer = null;
  var productResetArmed = false, productResetTimer = null;
  var settingsForm = { logoData:'', accounts:[], resetArmed:false, resetTimer:null };

  // ===== Formatos / utilidades =====
  function onlyDigits(s){ return String(s == null ? '' : s).replace(/[^\d]/g, ''); }
  function formatMoneyInput(el){
    var d = onlyDigits(el.value);
    if(d.length > 10) d = d.slice(0, 10);
    el.value = d ? Number(d).toLocaleString('es-CO') : '';
  }
  function parseMoney(str){
    var d = onlyDigits(str);
    return d ? parseInt(d, 10) : 0;
  }
  function setText(id, val){
    var el = document.getElementById(id);
    if(el) el.textContent = val;
  }
  function showMsg(id, text, isErr){
    var el = document.getElementById(id);
    if(!el) return;
    el.textContent = text || '';
    el.className = 'form-msg' + (text ? (isErr ? ' err' : ' ok') : '');
  }
  function isActiveOrder(o){
    return ['nuevo','aceptado','cocina','listo'].indexOf(o.status) >= 0;
  }
  function isAdmin(){ return !!(currentUser && currentUser.role === 'admin'); }
  function brandInfo(){
    try{
      if(S.getSettings) return S.getSettings();
    }catch(err){}
    return { name:'Retro Bull', tagline:'Burger & Grill', address:'Cra. 54 # 33-44, Barrio Obrero, Bello', whatsapp:'312 635 7425', logo:'' };
  }
  function applyBusinessSettings(){
    var st = brandInfo();
    var logo = st.logo || 'assets/logo.png';
    $$('.gate-logo, .topbar .brand img').forEach(function(img){ img.src = logo; img.alt = st.name; });
    $$('.topbar .brand').forEach(function(a){ a.setAttribute('aria-label', st.name + ' · inicio demo'); });
    var gateEyebrow = document.querySelector('#openGate .eyebrow');
    if(gateEyebrow) gateEyebrow.textContent = 'Caja · ' + st.name;
  }
  function adminOnlyMessage(){
    showAlert('🔒 Solo el administrador puede anular, reabrir o modificar facturas y descuentos.');
  }
  function countBy(list, status){
    return list.filter(function(o){ return o.status === status; }).length;
  }
  function showAlert(text){
    var el = $('#newAlert');
    if(!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(alertTimer);
    alertTimer = setTimeout(function(){ el.classList.remove('show'); }, 4200);
  }
  function isAppVisible(){
    var shell = $('#appShell');
    return !!(currentUser && currentShift && shell && !shell.hidden);
  }
  function syncBodyScroll(){
    var any = document.querySelector('.modal.show');
    document.body.style.overflow = any ? 'hidden' : '';
  }
  function openModalEl(id){
    var el = typeof id === 'string' ? $(id) : id;
    if(!el) return;
    el.classList.add('show');
    el.setAttribute('aria-hidden', 'false');
    syncBodyScroll();
  }
  function closeModalEl(id){
    var el = typeof id === 'string' ? $(id) : id;
    if(!el) return;
    el.classList.remove('show');
    el.setAttribute('aria-hidden', 'true');
    syncBodyScroll();
  }
  function closeAllModalsExceptPrint(){
    ['#closeModal','#inventoryModal','#purchasesModal','#usersModal','#payModal','#invoicesModal','#reportsModal','#emailsModal','#productsModal','#settingsModal','#auditModal'].forEach(function(id){
      var el = $(id);
      if(el && el.classList.contains('show')) closeModalEl(el);
    });
  }

  // ===== Render de pedidos =====
  function sortOrders(list){
    var rank = { nuevo:0, aceptado:1, cocina:2, listo:3, entregado:4, cancelado:5 };
    return list.slice().sort(function(a, b){
      var ra = rank[a.status] != null ? rank[a.status] : 9;
      var rb = rank[b.status] != null ? rank[b.status] : 9;
      if(ra !== rb) return ra - rb;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  function cardHtml(o){
    var st = S.statusInfo(o.status);
    var subtotal = S.orderSubtotal(o), disc = S.orderDiscount(o), payable = S.orderPayable(o);
    var paid = S.orderPaid(o), balance = S.orderBalance(o);
    var pays = S.orderPayments(o), pt = S.paymentTotals(o);
    var items = (o.items || []).map(function(it){
      var tags = '';
      if(it.guest) tags += '<span class="o-tag guest">Para: ' + esc(it.guest) + '</span>';
      if(it.note) tags += '<span class="o-tag note">Obs: ' + esc(it.note) + '</span>';
      var line = it.lineTotal != null ? it.lineTotal : (it.price || 0) * (it.qty || 1);
      return '<div class="o-item">' +
        '<span class="o-qty">' + esc(it.qty) + '×</span>' +
        '<span class="o-name">' + esc(it.name) + '</span>' +
        '<b class="o-line-total">' + money(line) + '</b>' +
        (tags ? '<div class="o-tags">' + tags + '</div>' : '') +
      '</div>';
    }).join('');

    var detail = [];
    if(o.mode === 'Mesa'){
      detail.push('<span><b>Mesa ' + esc(o.table || '—') + '</b>' + (o.contact ? ' · ' + esc(o.contact) : '') + '</span>');
    } else if(o.mode === 'Para llevar'){
      detail.push('<span><b>Para llevar</b>' + (o.contact ? ' · ' + esc(o.contact) : (o.customer ? ' · ' + esc(o.customer) : '')) + '</span>');
    } else {
      detail.push('<span><b>Domicilio:</b> ' + esc(o.address || '—') + '</span>');
      detail.push('<span><b>Tel:</b> ' + esc(o.phone || '—') + (o.ref ? ' · <b>Ref:</b> ' + esc(o.ref) : '') + '</span>');
      if(o.contact) detail.push('<span><b>Cliente:</b> ' + esc(o.contact) + '</span>');
    }
    if(o.email){
      detail.push('<span><b>Correo:</b> <a href="mailto:' + esc(o.email) + '" style="color:var(--gold);text-decoration:underline">' + esc(o.email) + '</a>' +
        (o.promoOptIn ? ' · <span style="color:var(--green);font-weight:700">Promos ✓</span>' : '') + '</span>');
    }

    var actions = '';
    var idAttr = ' data-id="' + esc(o.id) + '"';
    var admin = isAdmin();
    var cancelBtn = admin ? '<button type="button" class="btn btn-danger btn-sm" data-act="cancelar"' + idAttr + '>Cancelar</button>' : '';
    if(o.status === 'nuevo'){
      actions = '<button type="button" class="btn btn-gold btn-sm" data-act="aceptar"' + idAttr + '>Aceptar pedido</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="cuenta"' + idAttr + '>🧾 Cuenta</button>' +
        (admin ? '<button type="button" class="btn btn-danger btn-sm" data-act="cancelar"' + idAttr + '>Rechazar</button>' : '');
    } else if(o.status === 'aceptado'){
      actions = '<button type="button" class="btn btn-gold btn-sm" data-act="cocina"' + idAttr + '>Enviar a cocina →</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="comanda"' + idAttr + '>🖨 Comanda</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="cuenta"' + idAttr + '>🧾 Cuenta</button>' + cancelBtn;
    } else if(o.status === 'cocina'){
      actions = '<button type="button" class="btn btn-ghost btn-sm" data-act="comanda"' + idAttr + '>🖨 Comanda</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="cuenta"' + idAttr + '>🧾 Cuenta</button>' + cancelBtn;
    } else if(o.status === 'listo'){
      actions = '<button type="button" class="btn btn-green btn-sm" data-act="entregar"' + idAttr + '>💳 Cobrar y entregar ✓</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="cuenta"' + idAttr + '>🧾 Cuenta</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="comanda"' + idAttr + '>🖨 Comanda</button>' + cancelBtn;
    } else if(o.status === 'entregado'){
      actions = '<button type="button" class="btn btn-ghost btn-sm" data-act="imprimir"' + idAttr + '>🖨 Reimprimir recibo</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="factura"' + idAttr + '>🧾 Ver factura</button>';
    } else if(o.status === 'cancelado'){
      actions = admin ? '<button type="button" class="btn btn-ghost btn-sm" data-act="reabrir"' + idAttr + '>↺ Reabrir pedido</button>' : '';
    }

    var hint = '';
    if(o.status === 'nuevo') hint = '<div class="order-hint">Pedido nuevo sin aceptar. El pago se registra al cobrar: efectivo, transferencia o mixto.</div>';
    else if(o.status === 'aceptado') hint = '<div class="order-hint">Aceptado. Pulsa <b>Enviar a cocina</b> para que aparezca en la pantalla de Cocina.</div>';
    else if(o.status === 'cocina') hint = '<div class="order-hint">En cocina. Cuando esté listo, Cocina lo marca y aquí cambia a <b>Listo</b>.</div>';
    else if(o.status === 'listo') hint = '<div class="order-hint">Listo para cobrar y entregar. Abre el cobro para pago completo, mixto o <b>dividir la cuenta</b>.</div>';
    else if(o.status === 'cancelado') hint = '<div class="order-hint">Pedido cancelado. Puedes reabrirlo si fue un error.</div>';
    else if(o.status === 'entregado'){
      hint = '<div class="order-hint">Entregado' + (o.deliveredBy ? ' por <b>' + esc(o.deliveredBy) + '</b>' : '') + ' · ' + esc(S.fmtDateTime(o.deliveredAt || o.updatedAt)) + '</div>';
    }

    // Resumen de pagos / descuento
    var payLabel = pays.length ? 'Pagos' : 'Pago solicitado';
    var payStrong = esc(o.payment || 'Efectivo');
    if(pays.length){
      var byM = {};
      pays.forEach(function(p){ var m = p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo'; byM[m] = (byM[m] || 0) + (Number(p.amount) || 0); });
      payStrong = Object.keys(byM).map(function(m){ return m + ' ' + money(byM[m]); }).join(' · ');
    }
    var pinfo = '';
    if(disc > 0 || paid > 0){
      var pin = [];
      if(disc > 0){
        pin.push('<span>Subtotal ' + money(subtotal) + ' · Descuento' + (o.discountReason ? ' (' + esc(o.discountReason) + ')' : '') + ' <b>−' + money(disc) + '</b></span>');
      }
      if(paid > 0){
        pin.push('<span>Pagado <b>' + money(paid) + '</b> · Efectivo ' + money(pt.cash) + ' · Transferencia ' + money(pt.transfer) + '</span>');
      }
      if(balance > 0 && o.status !== 'cancelado'){
        pin.push('<span>Falta <b>' + money(balance) + '</b></span>');
      }
      if(paid > 0 && balance === 0){
        pin.push('<span>Pagado completo <b>✓</b></span>');
      }
      pinfo = '<div class="order-payinfo">' + pin.join('') + '</div>';
    }

    var sourceLabel = o.source === 'cliente' ? 'Carta cliente' : (o.source === 'simulado' ? 'Simulado' : 'Demo');
    return '<article class="order-card is-' + st.cls + '" data-id="' + esc(o.id) + '">' +
      '<div class="order-head">' +
        '<div>' +
          '<div class="order-code">' + esc(S.shortId(o.id)) + '</div>' +
          '<div class="order-when">' + esc(S.fmtDateTime(o.createdAt)) + ' · ' + esc(S.elapsed(o.createdAt)) + '</div>' +
        '</div>' +
        '<span class="status-pill ' + st.cls + '">' + esc(st.label) + '</span>' +
      '</div>' +
      '<div class="order-mode"><span class="mode-tag">' + S.modeIcon(o) + ' ' + esc(S.modeLabel(o)) + '</span><span class="source-tag">' + sourceLabel + '</span></div>' +
      '<div class="order-detail">' + detail.join('') + '</div>' +
      '<div class="order-items">' + items + '</div>' +
      '<div class="order-bottom">' +
        '<div class="order-pay"><b>' + payLabel + '</b><strong>' + payStrong + '</strong></div>' +
        '<div class="order-total"><span>' + (disc > 0 ? 'A pagar' : 'Total') + '</span><b>' + money(payable) + '</b></div>' +
      '</div>' + pinfo + hint +
      '<div class="order-actions">' + actions + '</div>' +
    '</article>';
  }

  function renderFilters(list){
    var box = $('#filters');
    if(!box) return;
    box.innerHTML = FILTERS.map(function(f){
      var count = f.id === 'todos' ? list.length : countBy(list, f.id);
      var active = currentFilter === f.id;
      return '<button type="button" class="chip' + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" data-filter="' + f.id + '">' + f.label + ' <b>' + count + '</b></button>';
    }).join('');
  }

  function renderOrders(list){
    var box = $('#orders');
    if(!box) return;
    var filtered = sortOrders(list).filter(function(o){
      return currentFilter === 'todos' ? true : o.status === currentFilter;
    });
    if(!filtered.length){
      var msg;
      if(!list.length){
        msg = '<div class="empty-orders"><b>No hay pedidos todavía</b>Los pedidos de la <a href="cliente.html?mesa=4" target="_blank" rel="noopener" style="color:var(--gold);text-decoration:underline">carta del cliente</a> llegan aquí automáticamente (demo entre pestañas). También puedes pulsar <b style="display:inline;font-family:var(--body);font-size:inherit;letter-spacing:0;color:var(--gold)">＋ Simular pedido</b>.</div>';
      } else {
        msg = '<div class="empty-orders"><b>Sin pedidos en este filtro</b>Prueba con otro estado o vuelve a <b style="display:inline;font-family:var(--body);font-size:inherit;letter-spacing:0;color:var(--gold)">Todos</b>.</div>';
      }
      box.innerHTML = msg;
      return;
    }
    box.innerHTML = filtered.map(cardHtml).join('');
  }

  function renderStats(list){
    var nuevos = countBy(list, 'nuevo');
    var aceptados = countBy(list, 'aceptado');
    var cocina = countBy(list, 'cocina');
    var listos = countBy(list, 'listo');
    var entregados = countBy(list, 'entregado');
    setText('statNuevo', nuevos);
    setText('statAceptados', aceptados);
    setText('statCocina', cocina);
    setText('statListos', listos);
    setText('statEntregados', entregados);
    var cardNuevo = document.getElementById('statNuevoCard');
    if(cardNuevo) cardNuevo.classList.toggle('is-live', nuevos > 0);
    document.title = (nuevos ? '(' + nuevos + ') ' + (nuevos === 1 ? 'Nuevo' : 'Nuevos') + ' · ' : '') + 'Caja — ' + brandInfo().name + ' (DEMO)';
  }

  function renderUserLabels(){
    if(!currentUser) return;
    setText('userName', currentUser.name);
    setText('userRole', S.ROLE_LABELS[currentUser.role] || currentUser.role);
    var btn = $('#usersBtn');
    if(btn) btn.textContent = currentUser.role === 'admin' ? 'Usuarios y claves' : 'Cambiar mi clave';
    var pbtn = $('#productsBtn');
    if(pbtn) pbtn.hidden = currentUser.role !== 'admin';
    var sbtn = $('#settingsBtn');
    if(sbtn) sbtn.hidden = currentUser.role !== 'admin';
    var rbtn = $('#resetBtn');
    if(rbtn) rbtn.hidden = currentUser.role !== 'admin';
    var abtn = $('#auditBtn');
    if(abtn) abtn.hidden = currentUser.role !== 'admin';
  }

  function renderSession(){
    if(!currentShift || !currentUser) return;
    var info = $('#shiftInfo');
    if(info) info.innerHTML = 'Turno abierto por <b>' + esc(currentShift.openedByName || currentShift.openedBy) + '</b> · desde ' + esc(S.fmtDateTime(currentShift.openedAt));
    var totals = S.shiftTotals(currentShift.id);
    var expected = currentShift.base + totals.cash - (totals.purchaseCash || 0);
    setText('cashInDrawer', money(expected));
    setText('shiftSales', money(totals.total));
    setText('summaryBase', money(currentShift.base));
    setText('summaryCashSales', money(totals.cash));
    setText('summaryTransferSales', money(totals.transfer));
    setText('summaryTotalSales', money(totals.total));
    setText('summaryPurchases', '−' + money(totals.purchaseTotal || 0));
    setText('summaryExpectedCash', money(expected));
  }

  function renderClosures(){
    var box = $('#closuresList');
    if(!box) return;
    var closures = S.listClosures();
    if(!closures.length){
      box.innerHTML = '<p class="closure-empty">Aún no hay cierres guardados. Pulsa “Cerrar caja” cuando termines el turno.</p>';
      return;
    }
    box.innerHTML = closures.slice(0, 4).map(function(c){
      var diffTxt = c.difference === 0 ? 'Cuadra ✓' : (c.difference > 0 ? 'Sobran ' + money(c.difference) : 'Faltan ' + money(-c.difference));
      var hasInv = Array.isArray(c.invoices) && c.invoices.length > 0;
      return '<div class="closure-row">' +
        '<div><b>Cierre #' + esc(c.number) + ' · ' + money(c.totalSales) + '</b>' +
        '<span>' + esc(S.fmtDateTime(c.closedAt)) + ' · ' + esc(c.closedByName || c.closedBy) + '<br>Contado ' + money(c.countedCash) + ' · ' + diffTxt + '</span></div>' +
        '<div class="cr-actions">' +
          '<button type="button" data-closure="' + esc(c.number) + '">🖨 Cierre</button>' +
          (hasInv ? '<button type="button" data-closure-invoices="' + esc(c.number) + '">🧾 Facturas</button>' : '') +
        '</div>' +
      '</div>';
    }).join('');
  }

  function renderAll(list){
    latestOrders = list || [];
    if(!isAppVisible()) return;
    renderUserLabels();
    renderStats(latestOrders);
    renderFilters(latestOrders);
    renderOrders(latestOrders);
    renderSession();
    renderClosures();
    if($('#closeModal') && $('#closeModal').classList.contains('show')) updateCloseModal();
    if($('#inventoryModal') && $('#inventoryModal').classList.contains('show')) renderInventory();
    if($('#purchasesModal') && $('#purchasesModal').classList.contains('show')) renderPurchases();
    if($('#reportsModal') && $('#reportsModal').classList.contains('show')) renderReports();
    updateEmailsCount();
    if($('#emailsModal') && $('#emailsModal').classList.contains('show')) renderEmailsModal();
    if($('#auditModal') && $('#auditModal').classList.contains('show') && isAdmin()) renderAuditModal();
  }

  function renderFromLatest(){
    if(isAppVisible()) renderAll(latestOrders);
  }

  // ===== Ticket =====
  function ticketHtml(o){
    var subtotal = S.orderSubtotal(o), discount = S.orderDiscount(o), payable = S.orderPayable(o);
    var pays = S.orderPayments(o), paid = S.orderPaid(o), balance = S.orderBalance(o), pt = S.paymentTotals(o);

    var rows = (o.items || []).map(function(it){
      var line = it.lineTotal != null ? it.lineTotal : (it.price || 0) * (it.qty || 1);
      var sub = [];
      if(it.guest) sub.push('Para: ' + esc(it.guest));
      if(it.note) sub.push('Obs: ' + esc(it.note));
      return '<tr><td>' + esc(it.qty) + '</td><td>' + esc(it.name) + '</td><td>' + money(line) + '</td></tr>' +
        (sub.length ? '<tr><td></td><td colspan="2" class="ticket-item-sub">' + sub.join(' · ') + '</td></tr>' : '');
    }).join('');

    var local = '';
    if(o.mode === 'Mesa'){
      local = '<div><b>Mesa:</b> ' + esc(o.table || '—') + '</div>' +
        (o.contact ? '<div><b>Cliente:</b> ' + esc(o.contact) + '</div>' : '');
    } else if(o.mode === 'Para llevar'){
      local = '<div><b>Para llevar:</b> ' + esc(o.contact || o.customer || '—') + '</div>';
    } else {
      local = '<div><b>Domicilio:</b> ' + esc(o.address || '—') + '</div>' +
        (o.ref ? '<div><b>Referencias:</b> ' + esc(o.ref) + '</div>' : '') +
        '<div><b>Teléfono:</b> ' + esc(o.phone || '—') + '</div>' +
        (o.contact ? '<div><b>Cliente:</b> ' + esc(o.contact) + '</div>' : '');
    }
    if(o.email) local += '<div><b>Correo:</b> ' + esc(o.email) + '</div>';
    if(!pays.length) local += '<div><b>Pago solicitado:</b> ' + esc(o.payment || 'Efectivo') + ' (por cobrar)</div>';

    var summary = '';
    if(discount > 0){
      summary += '<div class="ticket-line"><span>Subtotal</span><b>' + money(subtotal) + '</b></div>' +
        '<div class="ticket-line"><span>Descuento' + (o.discountReason ? ' (' + esc(o.discountReason) + ')' : '') + '</span><b>−' + money(discount) + '</b></div>';
    }
    summary += '<div class="ticket-tot"><span>' + (discount > 0 ? 'TOTAL A PAGAR' : 'TOTAL') + '</span><b>' + money(payable) + '</b></div>';
    if(pays.length){
      summary += '<hr class="ticket-sep">' +
        '<div class="ticket-pay-title">Forma de pago</div>' +
        '<div class="ticket-pay-line"><span>Efectivo</span><b>' + money(pt.cash) + '</b></div>' +
        '<div class="ticket-pay-line"><span>Transferencia</span><b>' + money(pt.transfer) + '</b></div>';
      if(pays.length > 1){
        summary += '<div class="ticket-pay-detail">' + pays.map(function(p, i){
          return '<div><span>' + esc(p.person || ('Pago ' + (i + 1))) + ' · ' + esc(p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo') + '</span><b>' + money(p.amount) + '</b></div>';
        }).join('') + '</div>';
      }
      summary += '<div class="ticket-paid' + (balance > 0 ? ' pending' : '') + '">' +
        (balance > 0 ? 'Pagado ' + money(paid) + ' · Falta ' + money(balance) : '✓ Pagado') + '</div>';
    } else {
      summary += '<div class="ticket-paid pending">Por cobrar</div>';
    }

    var brand = brandInfo();
    return '<h2>' + esc(brand.name) + '</h2>' +
      '<p class="t-sub">' + esc(brand.tagline || '') + ' · ' + esc(brand.address || '') + '<br>WhatsApp pedidos: ' + esc(brand.whatsapp || '') + '</p>' +
      '<hr class="ticket-sep">' +
      '<div class="ticket-meta"><span><b>PEDIDO ' + esc(S.shortId(o.id)) + '</b></span><span>DEMO</span></div>' +
      '<div class="ticket-meta"><span>' + esc(S.fmtDate(o.createdAt)) + '</span><span>' + esc(S.fmtTime(o.createdAt)) + '</span></div>' +
      '<hr class="ticket-sep">' +
      '<div class="ticket-box">' + local + '</div>' +
      '<hr class="ticket-sep">' +
      '<table class="ticket-items">' + rows + '</table>' +
      '<hr class="ticket-sep">' +
      summary +
      '<p class="ticket-foot">¡Gracias! Tu pedido pasa a cocina al confirmar el pago.<br>Documento DEMO sin valor fiscal.</p>';
  }

  // ===== Documentos: cierre de caja e inventario =====
  function docHeaderHtml(title, numHtml){
    var brand = brandInfo();
    return '<div class="doc-head">' +
      '<div><h2>' + esc(brand.name) + '</h2><div class="doc-brand">' + esc(brand.tagline || '') + ' · ' + esc(brand.address || '') + '<br>WhatsApp pedidos: ' + esc(brand.whatsapp || '') + '</div></div>' +
      '<div class="doc-title"><span>' + title + ' <i class="doc-badge-demo">Demo</i></span><b>' + numHtml + '</b></div>' +
    '</div>';
  }

  function docFamiliesHtml(rows){
    var fams = S.inventoryFamilies(rows || []);
    return '<div class="doc-families">' + fams.map(function(f){
      return '<span>' + esc(f.name) + ': <b>' + f.qty + ' und.</b></span>';
    }).join('') + '</div>';
  }

  function closureDocHtml(c, preview){
    var diff = Number(c.difference) || 0;
    var diffLabel = diff === 0 ? 'Cuadra' : (diff > 0 ? 'Sobran ' + money(diff) : 'Faltan ' + money(-diff));
    var diffCls = diff === 0 ? 'good' : 'bad';
    var cashSales = Number(c.cashSales) || 0, transferSales = Number(c.transferSales) || 0, totalSales = Number(c.totalSales) || 0;
    var discounts = Math.max(0, Number(c.discounts) || 0);
    var grossBefore = totalSales + discounts;
    var purchases = Array.isArray(c.purchases) ? c.purchases : [];
    var purTotals = S.purchaseTotals(purchases);
    var purTotal = c.purchaseTotal != null ? Number(c.purchaseTotal) || 0 : purTotals.total;
    var purCash = c.purchaseCash != null ? Number(c.purchaseCash) || 0 : purTotals.cash;
    var purTransfer = c.purchaseTransfer != null ? Number(c.purchaseTransfer) || 0 : purTotals.transfer;
    var orders = Array.isArray(c.orders) ? c.orders : [];
    var orderRows = orders.map(function(o){
      var oc = o.cash != null ? Number(o.cash) || 0 : (o.payment === 'Efectivo' ? Number(o.total) || 0 : 0);
      var ot = o.transfer != null ? Number(o.transfer) || 0 : (o.payment === 'Transferencia' ? Number(o.total) || 0 : 0);
      return '<tr><td>' + esc(S.shortId(o.id)) + '</td><td>' + esc(S.modeLabel(o)) + '</td><td class="num">' + money(oc) + '</td><td class="num">' + money(ot) + '</td><td class="num">' + money(o.total) + '</td></tr>';
    }).join('');
    if(!orderRows) orderRows = '<tr><td colspan="5">Sin pedidos entregados en el turno.</td></tr>';

    var meta = '<div class="doc-meta">' +
      '<div><span>Turno</span><b>' + esc(c.id || '—') + '</b></div>' +
      '<div><span>Estado</span><b>' + (preview ? 'Vista previa (sin confirmar)' : 'Cerrado') + '</b></div>' +
      '<div><span>Abrió</span><b>' + esc(c.openedByName || c.openedBy || '—') + (c.openedBy ? ' (' + esc(c.openedBy) + ')' : '') + '</b></div>' +
      '<div><span>Apertura</span><b>' + esc(c.openedAt ? S.fmtDateTime(c.openedAt) : '—') + '</b></div>' +
      '<div><span>Cerró</span><b>' + esc(c.closedByName || c.closedBy || '—') + (c.closedBy ? ' (' + esc(c.closedBy) + ')' : '') + '</b></div>' +
      '<div><span>Cierre</span><b>' + esc(c.closedAt ? S.fmtDateTime(c.closedAt) : '—') + '</b></div>' +
    '</div>';

    var totals = '<table class="doc-totals">' +
      '<tr><td>Base inicial (para cambios)</td><td>' + money(c.base) + '</td></tr>' +
      '<tr><td>Ventas en efectivo</td><td>' + money(cashSales) + '</td></tr>' +
      '<tr><td>Ventas por transferencia</td><td>' + money(transferSales) + '</td></tr>' +
      '<tr><td>Ventas antes de descuentos</td><td>' + money(grossBefore) + '</td></tr>' +
      '<tr><td>Descuentos aplicados</td><td>−' + money(discounts) + '</td></tr>' +
      '<tr class="grand"><td>Total ventas del turno</td><td>' + money(totalSales) + '</td></tr>' +
      '<tr><td>Compras del turno en efectivo</td><td>−' + money(purCash) + '</td></tr>' +
      '<tr><td>Compras del turno por transferencia</td><td>−' + money(purTransfer) + '</td></tr>' +
      '<tr><td>Total compras del turno (gastos)</td><td>−' + money(purTotal) + '</td></tr>' +
      '<tr><td>Efectivo esperado en caja</td><td>' + money(c.expectedCash) + '</td></tr>' +
      '<tr><td>Efectivo contado</td><td>' + money(c.countedCash) + '</td></tr>' +
      '<tr class="' + diffCls + '"><td>Diferencia</td><td>' + diffLabel + '</td></tr>' +
    '</table>';

    var ordersTable = '<table class="doc-table"><thead><tr><th>Pedido</th><th>Modo</th><th class="num">Efectivo</th><th class="num">Transfer.</th><th class="num">Total</th></tr></thead><tbody>' + orderRows + '</tbody>' +
      '<tfoot><tr><td colspan="2">Pedidos entregados: ' + esc(c.ordersCount || orders.length) + '</td><td class="num">' + money(cashSales) + '</td><td class="num">' + money(transferSales) + '</td><td class="num">' + money(totalSales) + '</td></tr></tfoot></table>';

    // Productos vendidos (conteo por producto y familias)
    var products = Array.isArray(c.products) ? c.products : [];
    var productsHtml = '';
    if(products.length){
      var nonzero = products.filter(function(r){ return (Number(r.qty) || 0) > 0; });
      var prodRows = nonzero.map(function(r){
        return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.cat) + '</td><td class="num">' + (Number(r.qty) || 0) + '</td><td class="num">' + money(r.total) + '</td></tr>';
      }).join('');
      if(!prodRows) prodRows = '<tr><td colspan="4">Sin productos vendidos en el turno.</td></tr>';
      var unitsTotal = products.reduce(function(s, r){ return s + (Number(r.qty) || 0); }, 0);
      productsHtml = '<div class="doc-section-title">Productos vendidos (unidades)</div>' + docFamiliesHtml(products) +
        '<table class="doc-table"><thead><tr><th>Producto</th><th>Categoría</th><th class="num">Unid.</th><th class="num">Total</th></tr></thead><tbody>' +
        prodRows + '</tbody><tfoot><tr><td colspan="2">Total productos (precio lista)</td><td class="num">' + unitsTotal + '</td><td class="num">' + money(products.reduce(function(s, r){ return s + (Number(r.total) || 0); }, 0)) + '</td></tr></tfoot></table>' +
        '<div class="doc-note-line">Los totales por producto están a precio de lista; los descuentos aplicados se restan en el resumen de caja.</div>';
    }

    var purchaseRows = purchases.map(function(p){
      return '<tr><td>' + esc(S.fmtTime(p.at)) + '</td><td>' + esc(p.desc) + (p.note ? ' <span class="doc-note-line">(' + esc(p.note) + ')</span>' : '') + '</td><td>' + esc(p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo') + '</td><td class="num">' + money(p.amount) + '</td></tr>';
    }).join('');
    var purchasesHtml = '<div class="doc-section-title">Compras del turno (detalle)</div>' +
      (purchases.length
        ? '<table class="doc-table doc-purchases-table"><thead><tr><th>Hora</th><th>Qué se compró</th><th>Pago</th><th class="num">Costo</th></tr></thead><tbody>' + purchaseRows + '</tbody>' +
          '<tfoot><tr><td colspan="3">Total compras del turno</td><td class="num">' + money(purTotal) + '</td></tr></tfoot></table>'
        : '<div class="doc-note-line">No se registraron compras durante este turno.</div>');

    return docHeaderHtml('Cierre de caja', 'N.º ' + esc(c.number)) + meta +
      '<div class="doc-cols"><div><div class="doc-section-title">Resumen de caja</div>' + totals + '</div>' +
      '<div><div class="doc-section-title">Pedidos entregados y pagos</div>' + ordersTable + '</div></div>' +
      productsHtml + purchasesHtml +
      '<div class="doc-sign"><div>Firma del cajero<br><b>' + esc(c.closedByName || c.closedBy || '') + '</b></div><div>Firma del administrador</div></div>' +
      '<p class="doc-foot">' + (preview ? 'Vista previa antes de confirmar. ' : '') + 'Cierre de caja · Demo local · Documento sin valor fiscal.</p>';
  }

  function inventoryTableParts(rows){
    var body = '', totalQty = 0, totalAmount = 0;
    S.CAT_ORDER.forEach(function(cat){
      var list = rows.filter(function(r){ return r.cat === cat; });
      if(!list.length) return;
      body += '<tr class="cat-row"><td colspan="4">' + esc(cat) + '</td></tr>';
      list.forEach(function(r){
        totalQty += r.qty; totalAmount += r.total;
        body += '<tr' + (r.qty ? '' : ' class="zero"') + '><td>' + esc(r.name) + '</td><td class="num">' + money(r.price) + '</td><td class="num">' + r.qty + '</td><td class="num">' + money(r.total) + '</td></tr>';
      });
    });
    return { body: body, totalQty: totalQty, totalAmount: totalAmount };
  }

  function computeInventoryData(shiftId){
    var rows = S.inventoryRows(shiftId);
    var parts = inventoryTableParts(rows);
    var delivered = S.list().filter(function(o){ return o.status === 'entregado' && o.shiftId === shiftId; });
    var discounts = 0;
    delivered.forEach(function(o){ discounts += S.orderDiscount(o); });
    return { rows: rows, parts: parts, units: parts.totalQty, gross: parts.totalAmount, discounts: discounts, net: Math.max(0, parts.totalAmount - discounts) };
  }

  function inventoryDocHtml(shift, totals, data){
    var parts = data.parts;
    var meta = '<div class="doc-meta">' +
      '<div><span>Turno</span><b>' + esc(shift.id || '—') + '</b></div>' +
      '<div><span>Abrió</span><b>' + esc(shift.openedByName || shift.openedBy || '—') + '</b></div>' +
      '<div><span>Apertura</span><b>' + esc(shift.openedAt ? S.fmtDateTime(shift.openedAt) : '—') + '</b></div>' +
      '<div><span>Emitido</span><b>' + esc(S.fmtDateTime(new Date().toISOString())) + '</b></div>' +
      '<div><span>Pedidos entregados</span><b>' + esc(totals.count) + '</b></div>' +
      '<div><span>Total neto vendido</span><b>' + money(data.net) + '</b></div>' +
    '</div>';
    var table = '<table class="doc-table">' +
      '<thead><tr><th>Producto</th><th class="num">Precio</th><th class="num">Vendidos</th><th class="num">Total</th></tr></thead>' +
      '<tbody>' + parts.body + '</tbody>' +
      '<tfoot>' +
        '<tr class="subtotal"><td colspan="2">Total productos</td><td class="num">' + parts.totalQty + ' und.</td><td class="num">' + money(parts.totalAmount) + '</td></tr>' +
        '<tr class="discount"><td colspan="3">Descuentos aplicados</td><td class="num">−' + money(data.discounts) + '</td></tr>' +
        '<tr class="net"><td colspan="3">Total neto vendido</td><td class="num">' + money(data.net) + '</td></tr>' +
      '</tfoot>' +
    '</table>';
    return docHeaderHtml('Inventario del turno', 'Unidades vendidas') + meta +
      '<div class="doc-section-title">Resumen por familias</div>' + docFamiliesHtml(data.rows) + table +
      '<div class="doc-sign"><div>Entregó / revisó</div><div>Recibió</div></div>' +
      '<p class="doc-foot">Inventario de salida del turno: unidades vendidas por producto en pedidos entregados.<br>No descuenta stock físico, mermas ni inventario inicial. Demo local · Documento sin valor fiscal.</p>';
  }

  // ===== Modal de impresión =====
  function openPrintModal(opts){
    var modal = $('#printModal'), win = $('#printWindow');
    if(!modal || !win) return;
    win.classList.toggle('is-ticket', opts.type === 'ticket');
    win.classList.toggle('is-doc', opts.type === 'doc');
    setText('printTitle', opts.title || 'Vista previa');
    var paper = $('#printPaper');
    if(paper) paper.innerHTML = opts.html || '';
    setText('printHint', opts.hint || (opts.type === 'ticket' ? TICKET_HINT : DOC_HINT));
    document.body.classList.toggle('print-ticket', opts.type === 'ticket');
    document.body.classList.toggle('print-doc', opts.type === 'doc');
    openModalEl(modal);
    modal.scrollTop = 0;
    var closeBtn = $('#printCloseX');
    if(closeBtn) closeBtn.focus({ preventScroll:true });
  }
  function closePrintModal(){
    var modal = $('#printModal');
    if(!modal) return;
    closeModalEl(modal);
    document.body.classList.remove('print-ticket', 'print-doc');
  }
  function openPrintTicket(id){
    var o = S.get(id);
    if(!o) return;
    openPrintModal({ type:'ticket', title:'Ticket · ' + S.shortId(o.id), html: ticketHtml(o), hint: TICKET_HINT });
  }
  function openPrintDoc(html, title, hint){
    openPrintModal({ type:'doc', title:title, html:html, hint:hint || DOC_HINT });
  }

  // ===== Comanda de cocina, cuenta de mesa y facturas =====
  function isDrinkItem(it){
    var id = String(it && it.id || '');
    if(S.isDrinkProduct) return S.isDrinkProduct(id);
    var cat = S.CATALOG;
    for(var i = 0; i < cat.length; i++){
      if(cat[i].id === id) return cat[i].cat === 'Sodas' || cat[i].cat === 'Gaseosas';
    }
    return /^(soda|gas)-/.test(id);
  }

  function orderLocalHtml(o){
    var out = '';
    if(o.mode === 'Mesa'){
      out += '<div><b>Mesa:</b> ' + esc(o.table || '—') + '</div>';
      if(o.contact) out += '<div><b>Cliente:</b> ' + esc(o.contact) + '</div>';
    } else if(o.mode === 'Para llevar'){
      out += '<div><b>Para llevar:</b> ' + esc(o.contact || o.customer || '—') + '</div>';
    } else {
      out += '<div><b>Domicilio:</b> ' + esc(o.address || '—') + '</div>' +
        (o.ref ? '<div><b>Referencias:</b> ' + esc(o.ref) + '</div>' : '') +
        '<div><b>Teléfono:</b> ' + esc(o.phone || '—') + '</div>' +
        (o.contact ? '<div><b>Cliente:</b> ' + esc(o.contact) + '</div>' : '');
    }
    if(o.email) out += '<div><b>Correo:</b> ' + esc(o.email) + (o.promoOptIn ? ' · Acepta promociones' : '') + '</div>';
    return out;
  }

  function comandaHtml(o){
    var foods = (o.items || []).filter(function(it){ return !isDrinkItem(it); });
    if(!foods.length) return '';
    var excluded = (o.items || []).length - foods.length;
    var itemsHtml = foods.map(function(it){
      var tags = '';
      if(it.guest) tags += '<span class="ci-tag">Para: ' + esc(it.guest) + '</span>';
      if(it.note) tags += '<span class="ci-tag note">⚠ ' + esc(it.note) + '</span>';
      return '<div class="comanda-item">' +
        '<span class="ci-qty">' + esc(it.qty) + '×</span>' +
        '<div><div class="ci-name">' + esc(it.name) + '</div>' +
        (tags ? '<div class="ci-tags">' + tags + '</div>' : '') +
        '</div>' +
      '</div>';
    }).join('');
    return '<div class="comanda-top"><span class="comanda-tag">Comanda de cocina</span><span class="comanda-demo">Demo</span></div>' +
      '<div class="comanda-code">' + esc(S.shortId(o.id)) + '</div>' +
      '<div class="comanda-mode">' + S.modeIcon(o) + ' ' + esc(S.modeLabel(o)) + '</div>' +
      '<div class="comanda-meta">' + esc(S.fmtDateTime(o.createdAt)) + ' · Solo alimentos (sin bebidas)</div>' +
      '<hr class="ticket-sep">' +
      '<div class="comanda-items">' + itemsHtml + '</div>' +
      '<hr class="ticket-sep">' +
      '<div class="comanda-foot">COMANDA DE COCINA' +
        (excluded > 0 ? ' · ' + excluded + ' bebida' + (excluded === 1 ? '' : 's') + ' no incluida' + (excluded === 1 ? '' : 's') : '') +
      '</div>' +
      '<p class="comanda-note">Documento DEMO sin valor fiscal.<br>En la operación real sale automáticamente en la impresora de cocina.</p>';
  }

  function openComandaOrNotify(id){
    var o = S.get(id);
    if(!o) return;
    var html = comandaHtml(o);
    if(!html){
      showAlert('Pedido ' + S.shortId(o.id) + ' aceptado. Solo tiene bebidas: no se imprime comanda de cocina.');
      return;
    }
    openPrintModal({
      type: 'ticket',
      title: 'Comanda de cocina · ' + S.shortId(o.id),
      html: html,
      hint: 'Comanda solo de alimentos (sin bebidas) en formato 80 mm. En producción sale automáticamente al aceptar el pedido; aquí pulsa Imprimir.'
    });
  }

  function billHtml(o){
    var subtotal = S.orderSubtotal(o), disc = S.orderDiscount(o), payable = S.orderPayable(o);
    var paid = S.orderPaid(o), balance = S.orderBalance(o);
    var rows = (o.items || []).map(function(it){
      var line = it.lineTotal != null ? it.lineTotal : (it.price || 0) * (it.qty || 1);
      var extra = 'Unitario ' + money(it.price);
      if(it.guest) extra += ' · Para: ' + esc(it.guest);
      if(it.note) extra += ' · Obs: ' + esc(it.note);
      return '<tr><td>' + esc(it.qty) + '</td><td><span class="bill-item-name">' + esc(it.name) + '</span><span class="bill-item-unit">' + extra + '</span></td><td>' + money(line) + '</td></tr>';
    }).join('');

    var summary = '';
    if(disc > 0){
      summary += '<div class="ticket-line"><span>Subtotal</span><b>' + money(subtotal) + '</b></div>' +
        '<div class="ticket-line"><span>Descuento' + (o.discountReason ? ' (' + esc(o.discountReason) + ')' : '') + '</span><b>−' + money(disc) + '</b></div>';
    }
    summary += '<div class="ticket-tot"><span>' + (disc > 0 ? 'TOTAL A PAGAR' : 'TOTAL') + '</span><b>' + money(payable) + '</b></div>';
    if(paid > 0){
      summary += '<div class="ticket-paid' + (balance > 0 ? ' pending' : '') + '">' +
        (balance > 0 ? 'Pagado ' + money(paid) + ' · Falta ' + money(balance) : '✓ Pagado') + '</div>';
    } else {
      summary += '<div class="ticket-paid pending">Cuenta por pagar</div>';
    }

    var billLocal = o.mode === 'Mesa'
      ? (o.contact ? '<div><b>Cliente:</b> ' + esc(o.contact) + '</div>' : '')
      : orderLocalHtml(o);
    var brand = brandInfo();
    return '<div class="bill-top">' +
        '<div><span class="bill-type">Cuenta de mesa <i class="bill-badge">Demo</i></span><h2>' + esc(brand.name) + '</h2></div>' +
        '<div class="bill-num">' + esc(S.shortId(o.id)) + '</div>' +
      '</div>' +
      '<div class="bill-sub">' + esc(brand.tagline || '') + ' · ' + esc(brand.address || '') + '<br>WhatsApp pedidos: ' + esc(brand.whatsapp || '') + '</div>' +
      '<hr class="ticket-sep">' +
      '<div class="ticket-meta"><span><b>' + S.modeIcon(o) + ' ' + esc(S.modeLabel(o)) + '</b></span><span>' + esc(S.fmtTime(o.createdAt)) + '</span></div>' +
      '<div class="ticket-meta"><span>' + esc(S.fmtDate(o.createdAt)) + '</span><span>DEMO</span></div>' +
      (billLocal ? '<div class="ticket-box">' + billLocal + '</div>' : '') +
      '<hr class="ticket-sep">' +
      '<table class="ticket-items">' + rows + '</table>' +
      '<hr class="ticket-sep">' +
      summary +
      '<p class="ticket-foot">Cuenta informativa con todos los productos (incluidas bebidas).<br>No es comprobante de pago · Documento DEMO sin valor fiscal.</p>';
  }

  function openBillPreview(id){
    var o = S.get(id);
    if(!o) return;
    openPrintModal({
      type: 'ticket',
      title: 'Cuenta de mesa · ' + S.shortId(o.id),
      html: billHtml(o),
      hint: 'Cuenta con todos los productos y el total a pagar. Se imprime en 80 mm (o en hoja normal). Cuando la mesa pida la cuenta, este es el documento.'
    });
  }

  function invoiceSnapshot(o){
    return {
      id: o.id,
      createdAt: o.createdAt,
      mode: o.mode,
      table: o.table || '',
      customer: o.customer || '',
      contact: o.contact || '',
      email: o.email || '',
      promoOptIn: !!o.promoOptIn,
      address: o.address || '',
      phone: o.phone || '',
      ref: o.ref || '',
      payment: o.payment || '',
      source: o.source || '',
      items: (o.items || []).map(function(it){
        return {
          id: it.id || '', name: it.name || '', qty: Number(it.qty) || 0, price: Number(it.price) || 0,
          lineTotal: it.lineTotal != null ? Number(it.lineTotal) : (Number(it.price) || 0) * (Number(it.qty) || 0),
          guest: it.guest || '', note: it.note || ''
        };
      }),
      subtotal: S.orderSubtotal(o),
      discountAmount: S.orderDiscount(o),
      discountType: o.discountType || '',
      discountValue: o.discountValue != null ? o.discountValue : '',
      discountReason: o.discountReason || '',
      discountBy: o.discountBy || '',
      payable: S.orderPayable(o),
      paid: S.orderPaid(o),
      balance: S.orderBalance(o),
      payments: S.orderPayments(o).map(function(p){
        return { method: p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo', amount: Number(p.amount) || 0, person: p.person || '', at: p.at || '', by: p.by || '' };
      }),
      deliveredAt: o.deliveredAt || o.updatedAt || o.createdAt,
      deliveredBy: o.deliveredBy || '',
      shiftId: o.shiftId || ''
    };
  }

  function invoiceDocHtml(inv){
    var items = inv.items || [];
    var rows = items.map(function(it){
      var sub = [];
      if(it.guest) sub.push('Para: ' + esc(it.guest));
      if(it.note) sub.push('Obs: ' + esc(it.note));
      return '<tr><td class="num">' + esc(it.qty) + '</td><td>' + esc(it.name) +
        (sub.length ? '<span class="doc-item-sub">' + sub.join(' · ') + '</span>' : '') + '</td>' +
        '<td class="num">' + money(it.price) + '</td><td class="num">' + money(it.lineTotal) + '</td></tr>';
    }).join('');
    if(!rows) rows = '<tr><td colspan="4">Sin productos.</td></tr>';

    var subtotal = Number(inv.subtotal != null ? inv.subtotal : inv.payable) || 0;
    var disc = Math.max(0, Number(inv.discountAmount) || 0);
    var payable = Number(inv.payable) || 0;
    var paid = Number(inv.paid) || 0, balance = Number(inv.balance) || 0;
    var payments = inv.payments || [];
    var cash = 0, transfer = 0;
    payments.forEach(function(p){
      var amt = Number(p.amount) || 0;
      if(p.method === 'Transferencia') transfer += amt; else cash += amt;
    });

    var foot = '';
    if(disc > 0){
      foot += '<tr class="subtotal"><td colspan="3">Subtotal</td><td class="num">' + money(subtotal) + '</td></tr>' +
        '<tr class="discount"><td colspan="3">Descuento' + (inv.discountReason ? ' (' + esc(inv.discountReason) + ')' : '') + '</td><td class="num">−' + money(disc) + '</td></tr>';
    }
    foot += '<tr class="net"><td colspan="3">Total a pagar</td><td class="num">' + money(payable) + '</td></tr>';

    var payRows = payments.map(function(p, i){
      return '<tr><td>' + esc(p.person || ('Pago ' + (i + 1))) + '</td><td>' + esc(p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo') + '</td><td>' + esc(p.at ? S.fmtTime(p.at) : '') + '</td><td class="num">' + money(p.amount) + '</td></tr>';
    }).join('');
    var payTable = payRows
      ? '<div class="doc-section-title">Detalle de pagos</div><table class="doc-table"><thead><tr><th>Persona / parte</th><th>Método</th><th>Hora</th><th class="num">Monto</th></tr></thead><tbody>' + payRows + '</tbody></table>'
      : '';

    var stateTxt = balance > 0 ? (paid > 0 ? 'Pago parcial' : 'Por cobrar') : 'Pagada';
    var meta = '<div class="doc-meta">' +
      '<div><span>Factura</span><b>' + esc(S.shortId(inv.id)) + '</b></div>' +
      '<div><span>Estado</span><b>' + stateTxt + '</b></div>' +
      '<div><span>Modo</span><b>' + esc(S.modeLabel(inv)) + '</b></div>' +
      '<div><span>Fecha</span><b>' + esc(S.fmtDateTime(inv.createdAt || inv.deliveredAt)) + '</b></div>' +
      '<div><span>Atendió / entregó</span><b>' + esc(inv.deliveredBy || '—') + '</b></div>' +
      '<div><span>Entregado</span><b>' + esc(inv.deliveredAt ? S.fmtDateTime(inv.deliveredAt) : '—') + '</b></div>' +
    '</div>';
    var local = '<div class="doc-client-box">' + orderLocalHtml(inv) +
      '<div><b>Pago:</b> ' + esc(inv.payment || '—') + '</div>' + '</div>';

    var payBreak = '<div class="doc-pay-break">' +
      '<span>Efectivo: <b>' + money(cash) + '</b></span>' +
      '<span>Transferencia: <b>' + money(transfer) + '</b></span>' +
      (paid > 0 && balance > 0 ? '<span>Pagado: <b>' + money(paid) + '</b></span><span>Saldo: <b>' + money(balance) + '</b></span>' : '') +
      (balance <= 0 && paid > 0 ? '<span>Estado: <b>Pagada ✓</b></span>' : (paid === 0 ? '<span>Estado: <b>Por cobrar</b></span>' : '')) +
    '</div>';

    return docHeaderHtml('Factura / recibo', esc(S.shortId(inv.id))) + meta + local +
      '<div class="doc-section-title">Productos</div>' +
      '<table class="doc-table"><thead><tr><th class="num">Cant.</th><th>Producto</th><th class="num">V. unit.</th><th class="num">Total</th></tr></thead>' +
      '<tbody>' + rows + '</tbody><tfoot>' + foot + '</tfoot></table>' +
      payBreak + payTable +
      '<p class="doc-foot">Factura informativa DEMO sin valor fiscal · Generada el ' + esc(S.fmtDateTime(new Date().toISOString())) + '.</p>';
  }

  function openInvoicePreview(inv){
    if(!inv) return;
    openPrintDoc(invoiceDocHtml(inv), 'Factura / recibo · ' + S.shortId(inv.id), DOC_HINT + ' Factura del pedido con productos, descuentos y pagos.');
  }

  function renderInvoicesList(){
    var box = $('#invoiceList');
    if(!box) return;
    if(!invoicesCtx.length){
      box.innerHTML = '<div class="invoice-empty">No hay facturas guardadas para mostrar.</div>';
      return;
    }
    box.innerHTML = invoicesCtx.map(function(inv, i){
      var cash = 0, transfer = 0;
      (inv.payments || []).forEach(function(p){ var a = Number(p.amount) || 0; if(p.method === 'Transferencia') transfer += a; else cash += a; });
      return '<div class="invoice-row" data-inv-idx="' + i + '">' +
        '<div class="ir-main">' +
          '<span class="ir-code">' + esc(S.shortId(inv.id)) + '</span>' +
          '<span class="ir-mode">' + S.modeIcon(inv) + ' ' + esc(S.modeLabel(inv)) + '</span>' +
          '<span class="ir-sub">' + esc(S.fmtTime(inv.deliveredAt || inv.createdAt)) + ' · ' + esc(inv.deliveredBy || inv.closedByName || '—') +
            ' · Efectivo ' + money(cash) + ' · Transferencia ' + money(transfer) +
            ' · Total ' + money(inv.payable) +
            (Number(inv.discountAmount) > 0 ? ' · Descuento −' + money(inv.discountAmount) : '') +
            (Number(inv.balance) > 0 ? ' · Falta ' + money(inv.balance) : '') +
          '</span>' +
        '</div>' +
        '<div class="ir-actions"><button type="button" class="btn btn-gold btn-sm" data-invoice-view="' + i + '">🧾 Ver factura</button></div>' +
      '</div>';
    }).join('');
  }

  function openInvoicesModal(invoices, title, kicker, summaryHtml){
    invoicesCtx = Array.isArray(invoices) ? invoices.slice() : [];
    setText('invListKicker', kicker || 'Facturas');
    setText('invListTitle', title || 'Facturas');
    var sumEl = $('#invListSummary');
    if(sumEl) sumEl.innerHTML = summaryHtml || '';
    renderInvoicesList();
    openModalEl('#invoicesModal');
  }
  function closeInvoicesModal(){ closeModalEl('#invoicesModal'); }

  function openInvoicesFromCurrentShift(){
    if(!currentShift) return;
    var list = S.list().filter(function(o){ return o.status === 'entregado' && o.shiftId === currentShift.id; })
      .sort(function(a, b){ return new Date(a.deliveredAt || a.createdAt).getTime() - new Date(b.deliveredAt || b.createdAt).getTime(); });
    var invs = list.map(invoiceSnapshot);
    var total = invs.reduce(function(s, x){ return s + (Number(x.payable) || 0); }, 0);
    openInvoicesModal(invs, 'Facturas del turno', 'Turno actual',
      '<b>' + invs.length + '</b> factura' + (invs.length === 1 ? '' : 's') + ' de pedidos entregados en este turno · Total <b>' + money(total) + '</b>. Toca “Ver factura” para revisar o imprimir cualquier mesa si hay dudas.');
  }
  function openInvoicesFromClosure(c){
    var invs = Array.isArray(c.invoices) ? c.invoices : [];
    var total = invs.reduce(function(s, x){ return s + (Number(x.payable) || 0); }, 0);
    openInvoicesModal(invs, 'Facturas del cierre #' + c.number, 'Cierre #' + c.number,
      invs.length
        ? '<b>' + invs.length + '</b> factura' + (invs.length === 1 ? '' : 's') + ' · Base ' + money(c.base) + ' · Efectivo ' + money(c.cashSales) + ' · Transferencia ' + money(c.transferSales) + ' · Total ' + money(total) + '. Toca “Ver factura” para revisar cualquier mesa.'
        : 'Este cierre no tiene detalle de facturas guardado.');
  }

  function renderOpenGateLastClosure(){
    var box = $('#openGateLast'), info = $('#openGateLastInfo');
    if(!box || !info) return;
    var closures = S.listClosures();
    if(!closures.length){ box.hidden = true; info.innerHTML = ''; return; }
    var c = closures[0];
    var diff = Number(c.difference) || 0;
    var diffTxt = diff === 0 ? 'Cuadra ✓' : (diff > 0 ? 'Sobran ' + money(diff) : 'Faltan ' + money(-diff));
    var invCount = Array.isArray(c.invoices) ? c.invoices.length : (Number(c.ordersCount) || 0);
    info.innerHTML = '<b>Cierre #' + esc(c.number) + '</b> · ' + esc(S.fmtDateTime(c.closedAt)) + ' · ' + esc(c.closedByName || c.closedBy || '—') +
      '<br>Base ' + money(c.base) + ' · Efectivo ' + money(c.cashSales) + ' · Transferencia ' + money(c.transferSales) + ' · Total ' + money(c.totalSales) +
      (Number(c.purchaseTotal) > 0 ? '<br>Compras del turno: −' + money(c.purchaseTotal) : '') +
      '<br>Contado ' + money(c.countedCash) + ' · ' + diffTxt + ' · ' + invCount + ' factura' + (invCount === 1 ? '' : 's');
    box.hidden = false;
  }

  // ===== Cobro: descuento, pago único/mixto y división de cuenta =====
  function setPayError(text){
    var e = $('#payError');
    if(e) e.textContent = text || '';
  }
  function setSplitMsg(text, isErr){
    var el = $('#splitMsg');
    if(!el) return;
    el.textContent = text || '';
    el.className = 'form-msg' + (text ? (isErr ? ' err' : ' ok') : '');
  }
  function makePaymentId(){
    return 'P-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function getPayOrder(){ return payState ? S.get(payState.orderId) : null; }
  function uniqueGuestNames(o){
    var names = [], seen = {};
    (o.items || []).forEach(function(it){
      var g = String(it.guest || '').trim();
      if(!g) return;
      var k = g.toLowerCase();
      if(seen[k]) return;
      seen[k] = true;
      names.push(g);
    });
    return names;
  }
  function formatInputAmount(n){
    var v = Math.round(Number(n) || 0);
    return v ? v.toLocaleString('es-CO') : '';
  }
  function resetMixAmounts(balance){
    if(!payState) return;
    var half = Math.floor((Number(balance) || 0) / 2);
    payState.mixCash = half;
    payState.mixTransfer = Math.max(0, (Number(balance) || 0) - half);
  }
  function updateMixInputs(){
    if(!payState) return;
    var cashEl = $('#payMixCash'), trEl = $('#payMixTransfer'), diffEl = $('#payMixDiff');
    if(cashEl) cashEl.value = formatInputAmount(payState.mixCash);
    if(trEl) trEl.value = formatInputAmount(payState.mixTransfer);
    if(diffEl){
      var o = getPayOrder();
      var balance = o ? S.orderBalance(o) : 0;
      var c = Number(payState.mixCash) || 0, t = Number(payState.mixTransfer) || 0;
      if(c > 0 && t > 0 && c + t === balance){
        diffEl.textContent = 'Efectivo ' + money(c) + ' + Transferencia ' + money(t) + ' = ' + money(balance) + ' ✓';
        diffEl.className = 'close-diff ok';
      } else {
        diffEl.textContent = 'En Mixto escribe un monto mayor a 0 en cada método (deben sumar ' + money(balance) + ').';
        diffEl.className = 'close-diff bad';
      }
    }
  }

  function syncDiscountInputsFromOrder(){
    var o = getPayOrder(); if(!o || !payState) return;
    var typeEl = $('#payDiscountType'), valEl = $('#payDiscountValue'), reasonEl = $('#payDiscountReason');
    if(!typeEl || !valEl || !reasonEl) return;
    typeEl.value = o.discountType === 'amount' ? 'amount' : 'percent';
    payState.discountType = typeEl.value;
    valEl.placeholder = '0';
    var stored = (Number(o.discountAmount) > 0 && o.discountValue != null && o.discountValue !== '') ? String(o.discountValue) : '';
    valEl.value = (typeEl.value === 'amount' && stored) ? formatInputAmount(onlyDigits(stored)) : stored;
    reasonEl.value = o.discountReason || '';
  }

  function renderPayHeader(){
    var o = getPayOrder(); if(!o) return;
    setText('payKicker', 'Cobrar pedido ' + S.shortId(o.id));
    setText('payTitle', 'Cobrar ' + S.shortId(o.id));
    var sum = $('#payOrderSummary');
    if(sum){
      var count = (o.items || []).reduce(function(s, it){ return s + (Number(it.qty) || 0); }, 0);
      sum.innerHTML = '<span class="pol-code">' + esc(S.shortId(o.id)) + '</span> ' + S.modeIcon(o) + ' <b>' + esc(S.modeLabel(o)) + '</b>' +
        (o.contact ? ' · ' + esc(o.contact) : '') + ' · ' + count + ' ítem' + (count === 1 ? '' : 's');
    }
  }

  function renderPayTotals(){
    var o = getPayOrder(); if(!o || !$('#payTotals')) return;
    var subtotal = S.orderSubtotal(o), disc = S.orderDiscount(o), payable = S.orderPayable(o);
    var paid = S.orderPaid(o), balance = S.orderBalance(o);
    $('#payTotals').innerHTML = '<div class="pay-tot-grid">' +
        '<div class="pay-tot-item"><span>Subtotal</span><b>' + money(subtotal) + '</b></div>' +
        '<div class="pay-tot-item discount"><span>Descuento</span><b>−' + money(disc) + '</b></div>' +
        '<div class="pay-tot-item due"><span>Total a pagar</span><b>' + money(payable) + '</b></div>' +
      '</div>' +
      '<div class="pay-paid-line"><span>Pagado: <b>' + money(paid) + '</b></span>' +
        (balance > 0 ? '<span>Saldo pendiente: <b>' + money(balance) + '</b></span>' : '<span class="paid-ok">✓ Pagado completo</span>') +
      '</div>';
  }

  function renderDiscountUI(){
    var o = getPayOrder(); if(!o) return;
    var admin = isAdmin();
    var form = $('#payDiscountForm'), locked = $('#payDiscountLocked');
    if(form) form.hidden = !admin;
    if(locked) locked.hidden = admin;
    var disc = S.orderDiscount(o);
    var applied = $('#payDiscountApplied'), removeBtn = $('#payDiscountRemove');
    if(applied){
      if(disc > 0){
        applied.hidden = false;
        applied.innerHTML = 'Descuento aplicado: <b>−' + money(disc) + '</b>' +
          (o.discountReason ? ' (' + esc(o.discountReason) + ')' : '') +
          (o.discountBy ? ' · por ' + esc(o.discountBy) : '') +
          (o.discountType === 'percent' && o.discountValue != null ? ' · ' + esc(o.discountValue) + '%' : '');
      } else {
        applied.hidden = true; applied.textContent = '';
      }
    }
    if(removeBtn) removeBtn.hidden = !(disc > 0);
  }

  function renderSinglePane(){
    var o = getPayOrder(); if(!o || !$('#paySingle')) return;
    var balance = S.orderBalance(o);
    var balEl = $('#singleBalance');
    if(balEl) balEl.innerHTML = balance > 0 ? 'Saldo pendiente: <b>' + money(balance) + '</b>' : '<b>Pedido pagado ✓</b>';
    var btn = $('#paySingleBtn');
    var methodsBox = $('#paySingle .pay-methods');
    var mixBox = $('#payMixedBox');
    if(balance <= 0){
      if(methodsBox) methodsBox.style.display = 'none';
      if(mixBox) mixBox.hidden = true;
      if(btn){ btn.textContent = 'Entregar pedido ✓'; btn.dataset.final = '1'; btn.disabled = false; }
      return;
    }
    if(btn){ btn.textContent = 'Cobrar y entregar ✓'; btn.dataset.final = '0'; btn.disabled = false; }
    if(methodsBox) methodsBox.style.display = '';
    var radios = $$('#paySingle input[name="payOneMethod"]');
    var found = false;
    radios.forEach(function(r){ if(r.value === payState.singleMethod){ r.checked = true; found = true; } });
    if(!found && radios[0]){ radios[0].checked = true; payState.singleMethod = radios[0].value; }
    if(mixBox) mixBox.hidden = payState.singleMethod !== 'Mixto';
    if(payState.singleMethod === 'Mixto') updateMixInputs();
  }

  function splitPaidCount(){
    return (payState && payState.parts) ? payState.parts.filter(function(p){ return !!p.paid; }).length : 0;
  }
  function splitSum(){
    return (payState && payState.parts ? payState.parts : []).reduce(function(s, p){ return s + (Number(p.amount) || 0); }, 0);
  }
  function splitLineTotal(o, it){
    var qty = Math.max(1, Number(it && it.qty) || 1);
    var line = it && it.lineTotal != null ? Number(it.lineTotal) : (Number(it && it.price) || 0) * qty;
    if(!isFinite(line)) line = 0;
    return Math.max(0, Math.round(line));
  }

  function splitNetLines(o){
    var items = (o && Array.isArray(o.items)) ? o.items : [];
    var gross = items.map(function(it){ return splitLineTotal(o, it); });
    if(!gross.length) return [];
    var total = gross.reduce(function(a, b){ return a + b; }, 0);
    var due = S.orderPayable(o);
    if(total <= 0 || due === total) return gross;
    if(due <= 0) return gross.map(function(){ return 0; });
    var out = gross.map(function(g){ return Math.round(g * due / total); });
    var diff = due - out.reduce(function(a, b){ return a + b; }, 0);
    if(diff !== 0) out[out.length - 1] = Math.max(0, out[out.length - 1] + diff);
    return out;
  }

  function splitPartItemsSum(part, netLines){
    if(!part || !Array.isArray(part.items)) return 0;
    return part.items.reduce(function(sum, idx){
      var n = Number(netLines[idx]);
      return sum + (isFinite(n) ? n : 0);
    }, 0);
  }

  function findSplitPart(pid){
    var parts = (payState && payState.parts) ? payState.parts : [];
    for(var i = 0; i < parts.length; i++){ if(parts[i].id === pid) return parts[i]; }
    return null;
  }

  function ensureSplitRest(){
    if(!payState || !payState.parts || !payState.parts.length) return null;
    var found = null;
    payState.parts.forEach(function(p){ if(p.id === payState.restPartId) found = p; });
    if(!found){
      for(var i = payState.parts.length - 1; i >= 0; i--){
        if(!payState.parts[i].paid){ found = payState.parts[i]; break; }
      }
      if(!found) found = payState.parts[payState.parts.length - 1];
      payState.restPartId = found.id;
    }
    return found;
  }

  function recomputeSplitAmounts(){
    var o = getPayOrder();
    if(!o || !payState || !payState.parts || !payState.parts.length) return;
    if(splitPaidCount() > 0) return; // con pagos parciales las partes quedan fijas
    var rest = ensureSplitRest();
    var due = S.orderPayable(o);
    var netLines = splitNetLines(o);
    var sumOthers = 0;
    payState.parts.forEach(function(p){
      if(!Array.isArray(p.items)) p.items = [];
      if(p === rest) return;
      if(p.manual != null){
        var m = Math.round(Number(p.manual));
        p.amount = (isFinite(m) && m >= 0) ? m : 0;
      } else {
        p.amount = splitPartItemsSum(p, netLines);
      }
      sumOthers += p.amount;
    });
    // Quien recibe el resto cubre la diferencia para que la suma siempre dé el total a pagar.
    rest.amount = Math.max(0, due - sumOthers);
    payState.splitCount = payState.parts.length;
  }

  function makeSplitPart(name, idx){
    return {
      id: 'SP-' + Date.now().toString(36) + '-' + idx + '-' + Math.random().toString(36).slice(2, 5),
      name: name || ('Persona ' + (idx + 1)),
      amount: 0, method: 'Efectivo', paid: false,
      items: [], manual: null
    };
  }

  function ensureSplitParts(force){
    var o = getPayOrder(); if(!o || !payState) return;
    if(payState.parts.length && !force){ ensureSplitRest(); return; }
    var n = Math.max(2, Math.min(12, Number(payState.splitCount) || 2));
    payState.splitCount = n;
    var due = S.orderPayable(o);
    var guests = uniqueGuestNames(o);
    var base = Math.floor(due / n), rem = due - base * n;
    var parts = [];
    for(var i = 0; i < n; i++){
      var part = makeSplitPart(guests[i] || ('Persona ' + (i + 1)), i);
      if(i < n - 1) part.manual = base + (i < rem ? 1 : 0);
      parts.push(part);
    }
    payState.parts = parts;
    payState.restPartId = parts[parts.length - 1].id;
    recomputeSplitAmounts();
  }

  function setSplitRest(pid){
    if(!payState || splitPaidCount() > 0) return;
    var oldRest = findSplitPart(payState.restPartId);
    var newRest = findSplitPart(pid);
    if(!newRest || newRest === oldRest) return;
    // Conserva el monto actual de quien dejaba de recibir el resto y convierte al nuevo en "resto".
    if(oldRest && !oldRest.paid) oldRest.manual = Math.round(Number(oldRest.amount) || 0);
    newRest.manual = null;
    payState.restPartId = newRest.id;
    recomputeSplitAmounts();
  }

  function addSplitPart(){
    if(!payState || splitPaidCount() > 0) return false;
    if(payState.parts.length >= 12){ setSplitMsg('Máximo 12 personas en la división.', true); return false; }
    ensureSplitParts(false);
    var oldRest = findSplitPart(payState.restPartId);
    if(oldRest && !oldRest.paid) oldRest.manual = Math.round(Number(oldRest.amount) || 0);
    var o = getPayOrder();
    var guests = o ? uniqueGuestNames(o) : [];
    var idx = payState.parts.length;
    var name = guests[idx] || ('Persona ' + (idx + 1));
    var part = makeSplitPart(name, idx);
    payState.parts.push(part);
    payState.restPartId = part.id;
    payState.splitCount = payState.parts.length;
    recomputeSplitAmounts();
    return true;
  }

  function removeLastSplitPart(){
    if(!payState || splitPaidCount() > 0) return false;
    if(payState.parts.length <= 2){ setSplitMsg('La cuenta se divide mínimo entre 2 personas.', true); return false; }
    var removed = payState.parts.pop();
    if(payState.restPartId === removed.id){
      var nextRest = payState.parts[payState.parts.length - 1];
      payState.restPartId = nextRest.id;
      nextRest.manual = null;
    }
    payState.splitCount = payState.parts.length;
    ensureSplitRest();
    recomputeSplitAmounts();
    return true;
  }

  function applyEqualSplit(){
    if(!payState || splitPaidCount() > 0) return;
    ensureSplitParts(false);
    var o = getPayOrder(); if(!o) return;
    var parts = payState.parts;
    var n = parts.length;
    var due = S.orderPayable(o);
    var base = Math.floor(due / n), rem = due - base * n;
    payState.restPartId = parts[parts.length - 1].id;
    parts.forEach(function(p, i){
      p.items = [];
      p.manual = null;
      if(i < n - 1) p.manual = base + (i < rem ? 1 : 0);
    });
    recomputeSplitAmounts();
  }

  function chooseOtherRest(exceptIdx){
    if(!payState) return null;
    var parts = payState.parts;
    for(var i = parts.length - 1; i >= 0; i--){
      if(i !== exceptIdx && !parts[i].paid) return parts[i];
    }
    return null;
  }

  function assignSplitLine(lineIdx, partId){
    if(!payState || splitPaidCount() > 0) return;
    var target = findSplitPart(partId);
    if(!target) return;
    var wasMine = (target.items || []).indexOf(lineIdx) >= 0;
    payState.parts.forEach(function(p){
      p.items = (p.items || []).filter(function(i){ return i !== lineIdx; });
    });
    if(!wasMine) target.items.push(lineIdx);
    if(target.id !== payState.restPartId) target.manual = null;
    recomputeSplitAmounts();
    renderSplitPane();
    setSplitMsg('', false);
  }

  function splitRowSubHtml(o, p, netLines){
    var items = (o && Array.isArray(o.items)) ? o.items : [];
    var bits = [];
    var sum = splitPartItemsSum(p, netLines);
    if(p.items && p.items.length){
      var names = p.items.map(function(idx){
        var it = items[idx];
        if(!it) return '';
        return (Number(it.qty) || 1) + '× ' + esc(it.name);
      }).filter(Boolean);
      bits.push('Productos: ' + names.join(' + ') + ' (' + money(sum) + ')');
      if(p.amount !== sum){
        var d = Number(p.amount) - sum;
        bits.push('ajuste ' + (d > 0 ? '+' : '−') + money(Math.abs(d)));
      }
    }
    if(p.id === payState.restPartId){
      bits.push((p.items && p.items.length) ? 'recibe el resto' : 'Recibe el resto de la cuenta');
    }
    return bits.join(' · ');
  }

  function updateSplitAmountsDom(){
    var o = getPayOrder(); if(!o || !payState) return;
    var netLines = splitNetLines(o);
    $$('#splitList .split-row').forEach(function(row){
      var idx = parseInt(row.dataset.idx, 10);
      var p = payState.parts[idx]; if(!p) return;
      var inp = row.querySelector('[data-part-amount]');
      if(inp && inp !== document.activeElement) inp.value = (Number(p.amount) ? formatInputAmount(p.amount) : '0');
      var sub = row.querySelector('.sp-sub');
      if(sub){
        var html = splitRowSubHtml(o, p, netLines);
        sub.innerHTML = html;
        sub.hidden = !html;
      }
    });
  }

  function syncSplitNameLabels(part){
    if(!part) return;
    var nm = String(part.name || '').trim() || 'Persona';
    $$('#splitAssignList .sa-chip[data-assign-part="' + part.id + '"]').forEach(function(btn){
      var on = btn.classList.contains('is-on');
      btn.textContent = (on ? '✓ ' : '') + nm;
    });
    var opt = document.querySelector('#splitRestSelect option[value="' + part.id + '"]');
    if(opt) opt.textContent = nm;
  }

  function updateSplitSummary(){
    var o = getPayOrder(); if(!o || !payState || !$('#splitSummary')) return;
    var due = S.orderPayable(o), sum = splitSum(), diff = due - sum;
    var paid = S.orderPaid(o), balance = S.orderBalance(o);
    var locked = splitPaidCount() > 0;
    var zeroPart = payState.parts.some(function(p){ return (Number(p.amount) || 0) <= 0; });
    var ok = diff === 0 && !zeroPart;
    var statusHtml = '';
    if(ok) statusHtml = '<span class="split-ok">✓</span>';
    else if(diff > 0) statusHtml = '<span class="split-warn">· faltan ' + money(diff) + '</span>';
    else if(diff < 0) statusHtml = '<span class="split-warn">· sobran ' + money(-diff) + '</span>';
    else statusHtml = '<span class="split-warn">· cada persona debe pagar algo mayor a 0</span>';
    var html = '<span>Total a pagar: <b>' + money(due) + '</b></span>';
    if(!locked){
      html += '<span>Asignado: <b>' + money(sum) + '</b> ' + statusHtml + '</span>';
    } else {
      html += '<span>Pagado <b>' + money(paid) + '</b> · ' +
        (balance > 0 ? 'Falta <b>' + money(balance) + '</b>' : '<span class="split-ok">✓ Cuenta pagada completa</span>') +
        '</span>';
    }
    $('#splitSummary').innerHTML = html;
    $$('#splitList .split-row').forEach(function(row){
      var pid = row.dataset.part;
      var part = findSplitPart(pid);
      var btn = row.querySelector('button.part-pay');
      if(!btn || !part) return;
      btn.textContent = 'Cobrar ' + money(part.amount);
      btn.disabled = locked ? ((Number(part.amount) || 0) <= 0) : !ok;
      btn.title = !ok && !locked ? (zeroPart ? 'Cada persona debe pagar un monto mayor a 0' : 'Primero ajusta las partes para que sumen el total a pagar') : '';
    });
    var deliverBtn = $('#splitDeliverBtn');
    if(deliverBtn) deliverBtn.hidden = !(locked && balance <= 0);
  }

  function renderSplitPane(){
    var o = getPayOrder(); if(!o || !payState || !$('#paySplit')) return;
    ensureSplitParts(false);
    var locked = splitPaidCount() > 0;
    if(!locked) recomputeSplitAmounts();
    ensureSplitRest();
    var netLines = splitNetLines(o);
    var count = payState.parts.length;
    setText('splitCountVal', String(count));
    var minus = $('#splitMinus'), plus = $('#splitPlus');
    if(minus) minus.disabled = locked || count <= 2;
    if(plus) plus.disabled = locked || count >= 12;
    var eq = $('#splitEqualBtn'), reset = $('#splitResetBtn');
    if(eq) eq.disabled = locked;
    if(reset) reset.disabled = locked;
    var addBtn = $('#splitAddBtn');
    if(addBtn) addBtn.disabled = locked || count >= 12;
    var restSel = $('#splitRestSelect');
    if(restSel){
      var restNow = ensureSplitRest();
      restSel.innerHTML = payState.parts.map(function(p, i){
        return '<option value="' + esc(p.id) + '"' + (restNow && restNow.id === p.id ? ' selected' : '') + '>' + esc(p.name || ('Persona ' + (i + 1))) + '</option>';
      }).join('');
      restSel.disabled = locked || count < 2;
    }
    var hint = $('#splitHint');
    if(hint) hint.innerHTML = locked
      ? 'Las partes ya están fijas porque hay pagos registrados. Cada persona paga su parte restante (efectivo o transferencia); al completar todo, pulsa <b>Entregar pedido</b>.'
      : 'Asigna los productos de cada persona o escribe el monto que paga. Quien <b>recibe el resto</b> cubre automáticamente lo que falte (por ejemplo, si alguien solo tiene $15.000).';
    // Asignación de productos por persona
    var assignEl = $('#splitAssignList');
    if(assignEl){
      var items = Array.isArray(o.items) ? o.items : [];
      if(!items.length){
        assignEl.innerHTML = '<p class="sa-empty">Este pedido no tiene productos para asignar.</p>';
      } else {
        assignEl.innerHTML = items.map(function(it, idx){
          var owner = null;
          payState.parts.forEach(function(p){ if((p.items || []).indexOf(idx) >= 0) owner = p; });
          var chips = payState.parts.map(function(p, pi){
            var on = !!(owner && owner.id === p.id);
            var dis = (locked || p.paid);
            return '<button type="button" class="sa-chip' + (on ? ' is-on' : '') + '" data-assign-line="' + idx + '" data-assign-part="' + esc(p.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"' + (dis ? ' disabled' : '') + '>' +
              (on ? '✓ ' : '') + esc(p.name || ('Persona ' + (pi + 1))) + '</button>';
          }).join('');
          var qty = Number(it.qty) || 1;
          var guest = it.guest ? '<span class="sa-guest">Para: ' + esc(it.guest) + '</span>' : '';
          var lineAmt = netLines[idx] != null ? netLines[idx] : splitLineTotal(o, it);
          return '<div class="sa-item' + (owner ? ' is-assigned' : '') + '" data-line="' + idx + '">' +
            '<div class="sa-item-top"><span class="sa-qty">' + qty + '×</span><b class="sa-name">' + esc(it.name) + '</b>' + guest + '<span class="sa-price">' + money(lineAmt) + '</span></div>' +
            '<div class="sa-chips">' + chips + '</div>' +
          '</div>';
        }).join('');
      }
    }
    var list = $('#splitList');
    if(list){
      list.innerHTML = payState.parts.map(function(p, i){
        var paid = !!p.paid;
        var isRest = p.id === payState.restPartId;
        var nameDis = locked ? ' disabled' : '';
        var amtDis = locked ? ' disabled' : '';
        var methodDis = paid || locked ? ' disabled' : '';
        var sub = splitRowSubHtml(o, p, netLines);
        var roleTag = '<span class="sp-role' + (isRest ? ' is-rest' : '') + '">' + (isRest ? '↔ Recibe el resto' : 'Paga su parte') + '</span>';
        return '<div class="split-row' + (paid ? ' is-paid' : '') + (isRest ? ' is-rest' : '') + '" data-idx="' + i + '" data-part="' + esc(p.id) + '">' +
          '<div class="split-row-head"><span class="sp-index">Persona ' + (i + 1) + '</span>' + roleTag + '</div>' +
          '<div class="split-row-main">' +
            '<input type="text" class="sp-name" data-part-name value="' + esc(p.name) + '" maxlength="30" placeholder="Persona ' + (i + 1) + '" aria-label="Nombre de la persona ' + (i + 1) + '"' + nameDis + '>' +
            '<div class="money-input sp-money"><span>$</span><input type="text" class="sp-amount" data-part-amount inputmode="numeric" value="' + (Number(p.amount) ? formatInputAmount(p.amount) : '0') + '" aria-label="Monto de ' + esc(p.name || ('Persona ' + (i + 1))) + '"' + amtDis + '></div>' +
            '<select class="sp-method" data-part-method aria-label="Método de pago de ' + esc(p.name || ('Persona ' + (i + 1))) + '"' + methodDis + '>' +
              '<option value="Efectivo"' + (p.method !== 'Transferencia' ? ' selected' : '') + '>💵 Efectivo</option>' +
              '<option value="Transferencia"' + (p.method === 'Transferencia' ? ' selected' : '') + '>📲 Transferencia</option>' +
            '</select>' +
          '</div>' +
          (sub ? '<div class="sp-sub">' + sub + '</div>' : '') +
          '<div class="split-row-action">' +
            (paid
              ? '<span class="paid-pill">✓ Pagado · ' + esc(p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo') + ' · ' + money(p.amount) + '</span>'
              : '<button type="button" class="btn btn-gold btn-sm part-pay" data-part-pay="' + esc(p.id) + '">Cobrar ' + money(p.amount) + '</button>') +
          '</div>' +
        '</div>';
      }).join('');
    }
    updateSplitSummary();
  }

  function renderPayTabs(){
    if(!payState) return;
    var isSingle = payState.mode !== 'split';
    var ts = $('#payTabSingle'), tp = $('#payTabSplit');
    if(ts){ ts.classList.toggle('active', isSingle); ts.setAttribute('aria-selected', isSingle ? 'true' : 'false'); }
    if(tp){ tp.classList.toggle('active', !isSingle); tp.setAttribute('aria-selected', !isSingle ? 'true' : 'false'); }
    var single = $('#paySingle'), split = $('#paySplit');
    if(single) single.hidden = !isSingle;
    if(split) split.hidden = isSingle;
  }

  function renderPayAll(){
    if(!payState || !getPayOrder()) return;
    renderPayHeader();
    renderPayTotals();
    renderDiscountUI();
    renderPayTabs();
    if(payState.mode === 'split') renderSplitPane(); else renderSinglePane();
  }

  function openPayModal(orderId){
    var o = S.get(orderId);
    if(!o) return;
    if(o.status !== 'listo'){
      showAlert('El pedido debe estar en estado Listo para cobrar.');
      return;
    }
    var balance = S.orderBalance(o);
    payState = {
      orderId: orderId,
      mode: 'single',
      singleMethod: (o.payment === 'Transferencia' ? 'Transferencia' : 'Efectivo'),
      mixCash: 0, mixTransfer: 0,
      splitCount: 2,
      parts: [],
      restPartId: null
    };
    if(o.split && Array.isArray(o.split.parts) && o.split.parts.length){
      payState.mode = 'split';
      payState.parts = o.split.parts.map(function(p){
        return Object.assign({}, p, {
          amount: Number(p.amount) || 0,
          paid: !!p.paid,
          method: p.method === 'Transferencia' ? 'Transferencia' : 'Efectivo',
          items: Array.isArray(p.items) ? p.items.slice() : [],
          manual: (p.manual != null && isFinite(Number(p.manual))) ? Number(p.manual) : null
        });
      });
      payState.splitCount = payState.parts.length;
      payState.restPartId = o.split.restPartId || null;
      ensureSplitRest();
    } else {
      var guests = uniqueGuestNames(o);
      if(guests.length >= 2) payState.splitCount = Math.min(guests.length, 6);
    }
    resetMixAmounts(balance);
    syncDiscountInputsFromOrder();
    setPayError('');
    showMsg('payDiscountMsg', '', false);
    setSplitMsg('', false);
    renderPayAll();
    openModalEl('#payModal');
  }

  function closePayModal(){
    var m = $('#payModal'); if(!m) return;
    closeModalEl(m);
    payState = null;
  }

  function handleDiscountSubmit(e){
    if(e) e.preventDefault();
    if(!isAdmin()){ showMsg('payDiscountMsg', 'Solo el administrador puede aplicar o quitar descuentos.', true); return; }
    var o = getPayOrder(); if(!o || !payState) return;
    var sub = S.orderSubtotal(o), paid = S.orderPaid(o);
    if(o.split && Array.isArray(o.split.parts) && paid > 0){
      showMsg('payDiscountMsg', 'Ya hay pagos parciales de una cuenta dividida. Termina de cobrar antes de cambiar el descuento.', true);
      return;
    }
    var type = $('#payDiscountType').value === 'amount' ? 'amount' : 'percent';
    var raw = $('#payDiscountValue').value.trim();
    if(!raw){
      showMsg('payDiscountMsg', 'Escribe el valor del descuento. Para quitarlo usa “Quitar”.', true);
      return;
    }
    var digits = onlyDigits(raw);
    var value = digits ? parseInt(digits, 10) : 0;
    var amount = 0;
    if(type === 'percent'){
      if(value < 0 || value > 100){ showMsg('payDiscountMsg', 'El porcentaje debe estar entre 0 y 100.', true); return; }
      amount = Math.round(sub * value / 100);
    } else {
      amount = value;
      if(amount > sub){ showMsg('payDiscountMsg', 'El descuento no puede superar el subtotal (' + money(sub) + ').', true); return; }
    }
    var newPayable = Math.max(0, sub - amount);
    if(newPayable < paid){
      showMsg('payDiscountMsg', 'El descuento deja el total (' + money(newPayable) + ') por debajo de lo ya pagado (' + money(paid) + ').', true);
      return;
    }
    var reason = ($('#payDiscountReason').value || '').trim().slice(0, 60);
    if(amount <= 0){
      S.update(o.id, { discountAmount:0, discountType:type, discountValue:0, discountReason:'', discountBy:'', discountAt:'', discountRemovedBy: currentUser ? currentUser.name : '' });
    } else {
      S.update(o.id, { discountAmount:amount, discountType:type, discountValue:value, discountReason:reason, discountBy:currentUser.name, discountAt:new Date().toISOString() });
    }
    if(splitPaidCount() === 0){ payState.parts = []; if(payState.mode === 'split') ensureSplitParts(true); }
    syncDiscountInputsFromOrder();
    renderPayAll();
    showMsg('payDiscountMsg', amount > 0 ? '✓ Descuento aplicado: −' + money(amount) + (reason ? ' (' + reason + ')' : '') + '.' : '✓ Descuento quitado.', false);
  }

  function removeDiscount(){
    if(!isAdmin()){ showMsg('payDiscountMsg', 'Solo el administrador puede aplicar o quitar descuentos.', true); return; }
    var o = getPayOrder(); if(!o || !payState) return;
    if(o.split && Array.isArray(o.split.parts) && S.orderPaid(o) > 0){
      showMsg('payDiscountMsg', 'Ya hay pagos parciales de una cuenta dividida. Termina de cobrar antes de quitar el descuento.', true);
      return;
    }
    S.update(o.id, { discountAmount:0, discountType:'', discountValue:0, discountReason:'', discountBy:'', discountAt:'', discountRemovedBy: currentUser ? currentUser.name : '' });
    if(splitPaidCount() === 0){ payState.parts = []; if(payState.mode === 'split') ensureSplitParts(true); }
    syncDiscountInputsFromOrder();
    renderPayAll();
    showMsg('payDiscountMsg', '✓ Descuento quitado.', false);
  }

  function finalizeDelivery(o){
    var now = new Date().toISOString();
    S.update(o.id, {
      status: 'entregado',
      deliveredAt: now,
      deliveredBy: currentUser.name,
      deliveredByUser: currentUser.username,
      shiftId: currentShift.id
    });
    var updated = S.get(o.id) || o;
    var pt = S.paymentTotals(updated);
    closePayModal();
    showAlert('✅ Pedido ' + S.shortId(o.id) + ' entregado · Total ' + money(S.orderPayable(updated)) + ' · Efectivo ' + money(pt.cash) + ' · Transferencia ' + money(pt.transfer));
  }

  function paySingleAction(){
    var o = getPayOrder(); if(!o) return;
    setPayError('');
    var balance = S.orderBalance(o);
    if(balance <= 0){ finalizeDelivery(o); return; }
    var selected = document.querySelector('#paySingle input[name="payOneMethod"]:checked');
    var method = selected ? selected.value : 'Efectivo';
    var lines = [];
    if(method === 'Efectivo' || method === 'Transferencia'){
      lines.push({ method: method, amount: balance, person: '' });
    } else if(method === 'Mixto'){
      var c = Math.max(0, Number(payState.mixCash) || 0);
      var t = balance - c;
      if(c <= 0 || t <= 0){
        setPayError('En Mixto escribe un monto mayor a 0 en efectivo y otro en transferencia.');
        return;
      }
      if(c + t !== balance){
        setPayError('Los montos de Mixto deben sumar el saldo pendiente (' + money(balance) + ').');
        return;
      }
      lines.push({ method:'Efectivo', amount:c, person:'' });
      lines.push({ method:'Transferencia', amount:t, person:'' });
    } else {
      setPayError('Elige un método de pago.');
      return;
    }
    var now = new Date().toISOString();
    var existing = S.orderPayments(o);
    var newPays = existing.concat(lines.map(function(l){
      return { id: makePaymentId(), amount: l.amount, method: l.method, person: l.person, at: now, by: currentUser.name, shiftId: currentShift.id };
    }));
    S.update(o.id, {
      payments: newPays,
      status: 'entregado',
      deliveredAt: now,
      deliveredBy: currentUser.name,
      deliveredByUser: currentUser.username,
      shiftId: currentShift.id
    });
    var updated = S.get(o.id) || o;
    var pt = S.paymentTotals(updated);
    closePayModal();
    showAlert('✅ Pedido ' + S.shortId(o.id) + ' cobrado y entregado · Total ' + money(S.orderPayable(updated)) + ' · Efectivo ' + money(pt.cash) + ' · Transferencia ' + money(pt.transfer));
  }

  function payPart(pid){
    var o = getPayOrder(); if(!o || !payState) return;
    setPayError('');
    var idx = -1, part = null;
    payState.parts.forEach(function(p, i){ if(p.id === pid){ idx = i; part = p; } });
    if(!part || part.paid) return;
    var locked = splitPaidCount() > 0;
    var due = S.orderPayable(o);
    if(!locked){
      var sum = splitSum();
      if(sum !== due){
        setSplitMsg('Las partes deben sumar exactamente ' + money(due) + ' (van ' + money(sum) + '). Ajusta los montos.', true);
        return;
      }
      if(payState.parts.some(function(p){ return (Number(p.amount) || 0) <= 0; })){
        setSplitMsg('Cada persona debe tener un monto mayor a 0.', true);
        return;
      }
    }
    var name = String(part.name || '').trim() || ('Persona ' + (idx + 1));
    var amount = Math.round(Number(part.amount) || 0);
    if(amount <= 0){ setSplitMsg('El monto de esta parte debe ser mayor a 0.', true); return; }
    var method = part.method === 'Transferencia' ? 'Transferencia' : 'Efectivo';
    var now = new Date().toISOString();
    var payId = makePaymentId();
    var existing = S.orderPayments(o);
    var newPays = existing.concat([{ id: payId, amount: amount, method: method, person: name, at: now, by: currentUser.name, shiftId: currentShift.id }]);
    var newParts = payState.parts.map(function(p, i){
      if(i === idx) return Object.assign({}, p, { name:name, amount:amount, method:method, paid:true, paymentId:payId, paidAt:now });
      return Object.assign({}, p);
    });
    S.update(o.id, {
      payments: newPays,
      split: { parts: newParts, restPartId: payState.restPartId, createdAt: (o.split && o.split.createdAt) || now, updatedAt: now }
    });
    payState.parts = newParts;
    renderPayAll();
    var fresh = getPayOrder();
    var bal = fresh ? S.orderBalance(fresh) : 0;
    setSplitMsg('✓ Pago registrado: ' + name + ' · ' + method + ' · ' + money(amount) + (bal <= 0 ? '. ¡Cuenta pagada completa! Ya puedes entregar el pedido.' : '. Falta ' + money(bal) + '.'), false);
  }

  function handleSplitDeliver(){
    var o = getPayOrder(); if(!o || !payState) return;
    if(splitPaidCount() <= 0 || S.orderBalance(o) > 0){
      setSplitMsg('Todavía falta cobrar ' + money(S.orderBalance(o)) + ' para entregar el pedido.', true);
      return;
    }
    finalizeDelivery(o);
  }

  // ===== Cierre de caja =====
  function nextClosureNumber(){
    var max = 0;
    S.listClosures().forEach(function(c){ if((c.number || 0) > max) max = c.number; });
    return max + 1;
  }
  function closeSummaryHtml(totals, expected){
    return '<div class="cs-item"><span>Abrió</span><b>' + esc(currentShift.openedByName || currentShift.openedBy) + '</b></div>' +
      '<div class="cs-item"><span>Apertura</span><b>' + esc(S.fmtDateTime(currentShift.openedAt)) + '</b></div>' +
      '<div class="cs-item"><span>Base inicial</span><b>' + money(currentShift.base) + '</b></div>' +
      '<div class="cs-item"><span>Pedidos entregados</span><b>' + totals.count + '</b></div>' +
      '<div class="cs-item"><span>Ventas en efectivo</span><b>' + money(totals.cash) + '</b></div>' +
      '<div class="cs-item"><span>Ventas por transferencia</span><b>' + money(totals.transfer) + '</b></div>' +
      '<div class="cs-item"><span>Descuentos aplicados</span><b>−' + money(totals.discounts || 0) + '</b></div>' +
      '<div class="cs-item gold"><span>Total ventas del turno</span><b>' + money(totals.total) + '</b></div>' +
      '<div class="cs-item"><span>Compras del turno (gastos)</span><b>−' + money(totals.purchaseTotal || 0) + '</b></div>' +
      '<div class="cs-item green"><span>Efectivo esperado en caja</span><b>' + money(expected) + '</b></div>';
  }
  function updateCloseModal(){
    if(!currentShift || !$('#closeModal').classList.contains('show')) return;
    var totals = S.shiftTotals(currentShift.id);
    var expected = currentShift.base + totals.cash - (totals.purchaseCash || 0);
    closeCtx = { totals: totals, expected: expected };
    var sum = $('#closeSummary');
    if(sum) sum.innerHTML = closeSummaryHtml(totals, expected);
    var active = latestOrders.filter(isActiveOrder);
    var warn = $('#closeWarning');
    if(active.length){
      if(warn){
        warn.innerHTML = 'Hay <b>' + active.length + '</b> pedido' + (active.length === 1 ? '' : 's') + ' activo' + (active.length === 1 ? '' : 's') + ' (nuevo, aceptado, en cocina o listo). Entrégalo(s) o cancélalo(s) antes de cerrar caja.';
        warn.hidden = false;
      }
      var countBox = $('#closeCountBox'); if(countBox) countBox.hidden = true;
      var cb = $('#closeConfirmBtn'); if(cb) cb.disabled = true;
      var pb = $('#closePrintBtn'); if(pb) pb.disabled = true;
      var err = $('#closeError'); if(err) err.textContent = '';
    } else {
      if(warn) warn.hidden = true;
      var box = $('#closeCountBox'); if(box) box.hidden = false;
      var cb2 = $('#closeConfirmBtn'); if(cb2) cb2.disabled = false;
      var pb2 = $('#closePrintBtn'); if(pb2) pb2.disabled = false;
      updateCloseDiff();
    }
  }
  function updateCloseDiff(){
    var diffEl = $('#closeDiff'), input = $('#closeCounted');
    if(!diffEl || !input || !closeCtx){ return; }
    var raw = input.value.trim();
    if(!raw){
      diffEl.textContent = 'Escribe el efectivo contado para calcular la diferencia.';
      diffEl.className = 'close-diff';
      return;
    }
    var counted = parseMoney(raw);
    var diff = counted - closeCtx.expected;
    if(diff === 0){
      diffEl.textContent = 'Cuadra ✓ Lo contado es igual al efectivo esperado.';
      diffEl.className = 'close-diff ok';
    } else if(diff > 0){
      diffEl.textContent = 'Sobran ' + money(diff) + ' en caja.';
      diffEl.className = 'close-diff bad';
    } else {
      diffEl.textContent = 'Faltan ' + money(-diff) + ' en caja.';
      diffEl.className = 'close-diff bad';
    }
  }
  function openCloseModal(){
    if(!currentShift || !currentUser) return;
    var input = $('#closeCounted');
    if(input) input.value = '';
    var err = $('#closeError'); if(err) err.textContent = '';
    openModalEl('#closeModal');
    updateCloseModal();
  }
  function buildPendingClosure(){
    if(!currentShift || !currentUser || !closeCtx) return { ok:false, error:'No hay un turno abierto.' };
    var active = latestOrders.filter(isActiveOrder);
    if(active.length) return { ok:false, error:'Hay ' + active.length + ' pedido(s) activo(s). Entrégalo(s) o cancélalo(s) antes de cerrar caja.' };
    var raw = $('#closeCounted').value.trim();
    if(!raw) return { ok:false, error:'Escribe el efectivo que contaste en caja (puede ser 0).' };
    var counted = parseMoney(raw);
    var totals = S.shiftTotals(currentShift.id);
    var expected = currentShift.base + totals.cash - (totals.purchaseCash || 0);
    var orders = totals.orders.map(function(o){
      var pt = S.paymentTotals(o);
      return { id:o.id, mode:o.mode, table:o.table || '', payment:o.payment || 'Efectivo', total:S.orderPayable(o), cash:pt.cash, transfer:pt.transfer, at:o.deliveredAt || o.updatedAt || o.createdAt };
    });
    var products = S.inventoryRows(currentShift.id);
    return {
      ok: true,
      data: {
        number: nextClosureNumber(),
        id: currentShift.id,
        openedBy: currentShift.openedBy,
        openedByName: currentShift.openedByName,
        openedAt: currentShift.openedAt,
        closedBy: currentUser.username,
        closedByName: currentUser.name,
        closedAt: new Date().toISOString(),
        base: currentShift.base,
        cashSales: totals.cash,
        transferSales: totals.transfer,
        totalSales: totals.total,
        expectedCash: expected,
        countedCash: counted,
        difference: counted - expected,
        ordersCount: totals.count,
        discounts: totals.discounts || 0,
        purchaseTotal: totals.purchaseTotal || 0,
        purchaseCash: totals.purchaseCash || 0,
        purchaseTransfer: totals.purchaseTransfer || 0,
        purchases: totals.purchases || [],
        orders: orders,
        products: products,
        invoices: totals.orders.slice().sort(function(a, b){ return new Date(a.deliveredAt || a.createdAt).getTime() - new Date(b.deliveredAt || b.createdAt).getTime(); }).map(invoiceSnapshot),
        preview: true
      }
    };
  }
  function handleClosePrint(){
    var res = buildPendingClosure();
    var err = $('#closeError');
    if(!res.ok){ if(err) err.textContent = res.error; return; }
    if(err) err.textContent = '';
    openPrintDoc(closureDocHtml(res.data, true), 'Cierre de caja · vista previa', DOC_HINT + ' Este documento es preliminar hasta confirmar el cierre.');
  }
  function handleCloseConfirm(){
    var res = buildPendingClosure();
    var err = $('#closeError');
    if(!res.ok){ if(err) err.textContent = res.error; return; }
    if(err) err.textContent = '';
    var closure = S.closeShift(res.data);
    currentShift = null;
    closeModalEl('#closeModal');
    var diffTxt = closure.difference === 0 ? 'Cuadra ✓' : (closure.difference > 0 ? 'Sobran ' + money(closure.difference) : 'Faltan ' + money(-closure.difference));
    var notice = 'Cierre #' + closure.number + ' guardado · Base ' + money(closure.base) + ' · Ventas ' + money(closure.totalSales) + ' · Efectivo contado ' + money(closure.countedCash) + ' · ' + diffTxt + '. Puedes abrir una caja nueva cuando quieras.';
    showOpenGate(notice);
    openPrintDoc(closureDocHtml(closure, false), 'Cierre de caja · #' + closure.number, DOC_HINT);
  }

  // ===== Inventario =====
  function openInventoryModal(){
    if(!currentShift || !currentUser) return;
    renderInventory();
    openModalEl('#inventoryModal');
  }
  function renderInventory(){
    if(!currentShift || !$('#inventoryModal')) return;
    var totals = S.shiftTotals(currentShift.id);
    var data = computeInventoryData(currentShift.id);
    var fams = S.inventoryFamilies(data.rows);
    var sum = $('#invSummary');
    if(sum){
      sum.innerHTML = 'Turno abierto por <b>' + esc(currentShift.openedByName || currentShift.openedBy) + '</b> · ' + esc(S.fmtDateTime(currentShift.openedAt)) +
        '<br>Unidades vendidas en <b>' + totals.count + '</b> pedido' + (totals.count === 1 ? '' : 's') + ' entregado' + (totals.count === 1 ? '' : 's') + ': ' +
        fams.map(function(f){ return f.name + ' <b>' + f.qty + '</b>'; }).join(' · ') +
        '.<br>Productos: <b>' + money(data.gross) + '</b> · Descuentos: <b>−' + money(data.discounts) + '</b> · Neto vendido: <b>' + money(data.net) + '</b>.';
    }
    var wrap = $('#invTable');
    if(wrap){
      wrap.innerHTML = '<table class="inv-table">' +
        '<thead><tr><th>Producto</th><th class="num">Precio</th><th class="num">Vendidos</th><th class="num">Total</th></tr></thead>' +
        '<tbody>' + data.parts.body + '</tbody>' +
        '<tfoot>' +
          '<tr class="subtotal"><td colspan="2">Total productos</td><td class="num">' + data.units + ' und.</td><td class="num">' + money(data.gross) + '</td></tr>' +
          '<tr class="discount"><td colspan="3">Descuentos aplicados</td><td class="num">−' + money(data.discounts) + '</td></tr>' +
          '<tr class="net"><td colspan="3">Total neto vendido</td><td class="num">' + money(data.net) + '</td></tr>' +
        '</tfoot>' +
      '</table>';
    }
  }
  function handleInventoryPrint(){
    if(!currentShift) return;
    var totals = S.shiftTotals(currentShift.id);
    var data = computeInventoryData(currentShift.id);
    openPrintDoc(inventoryDocHtml(currentShift, totals, data), 'Inventario del turno', DOC_HINT + ' Es un reporte de unidades vendidas por producto; no descuenta stock físico.');
  }

  // ===== Reportes por semana / mes / año (a partir de cierres guardados) =====
  function monthNames(){ return ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']; }
  function startOfDay(d){ var x = new Date(d); x.setHours(0,0,0,0); return x; }
  function endOfDay(d){ var x = new Date(d); x.setHours(23,59,59,999); return x; }
  function reportRange(mode, anchor){
    var ref = new Date(anchor);
    if(mode === 'day'){
      return { start: startOfDay(ref), end: endOfDay(ref) };
    }
    if(mode === 'week'){
      var day = ref.getDay();
      var diff = (day === 0 ? -6 : 1 - day); // semana de lunes a domingo
      var s = startOfDay(ref); s.setDate(s.getDate() + diff);
      var e = endOfDay(s); e.setDate(e.getDate() + 6);
      return { start: s, end: e };
    }
    if(mode === 'month'){
      return { start: new Date(ref.getFullYear(), ref.getMonth(), 1, 0,0,0,0), end: new Date(ref.getFullYear(), ref.getMonth() + 1, 0, 23,59,59,999) };
    }
    if(mode === 'year'){
      return { start: new Date(ref.getFullYear(), 0, 1, 0,0,0,0), end: new Date(ref.getFullYear(), 11, 31, 23,59,59,999) };
    }
    return { start: null, end: null };
  }
  function reportShortLabel(mode, anchor, range){
    var m = monthNames();
    if(mode === 'day'){
      return 'Día ' + anchor.getDate() + ' ' + m[anchor.getMonth()].slice(0,3) + ' ' + anchor.getFullYear();
    }
    if(mode === 'week'){
      var s = range.start, e = range.end;
      if(s.getFullYear() !== e.getFullYear()) return 'Semana ' + s.getDate() + ' ' + m[s.getMonth()].slice(0,3) + ' ' + s.getFullYear() + ' – ' + e.getDate() + ' ' + m[e.getMonth()].slice(0,3) + ' ' + e.getFullYear();
      if(s.getMonth() !== e.getMonth()) return 'Semana ' + s.getDate() + ' ' + m[s.getMonth()].slice(0,3) + ' – ' + e.getDate() + ' ' + m[e.getMonth()].slice(0,3) + ' ' + e.getFullYear();
      return 'Semana ' + s.getDate() + '–' + e.getDate() + ' ' + m[e.getMonth()].slice(0,3) + ' ' + e.getFullYear();
    }
    if(mode === 'month'){
      var name = m[anchor.getMonth()];
      return name.charAt(0).toUpperCase() + name.slice(1) + ' ' + anchor.getFullYear();
    }
    if(mode === 'year') return 'Año ' + anchor.getFullYear();
    return 'Todo el historial';
  }
  function reportFullLabel(mode, anchor, range){
    var m = monthNames();
    if(mode === 'day'){
      var wd = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'][anchor.getDay()];
      return wd.charAt(0).toUpperCase() + wd.slice(1) + ', ' + anchor.getDate() + ' de ' + m[anchor.getMonth()] + ' de ' + anchor.getFullYear();
    }
    if(mode === 'week'){
      var s = range.start, e = range.end;
      var sTxt = s.getDate() + ' de ' + m[s.getMonth()];
      var eTxt = e.getDate() + ' de ' + m[e.getMonth()];
      if(s.getFullYear() !== e.getFullYear()) return 'Semana del ' + sTxt + ' de ' + s.getFullYear() + ' al ' + eTxt + ' de ' + e.getFullYear();
      if(s.getMonth() !== e.getMonth()) return 'Semana del ' + sTxt + ' al ' + eTxt + ' de ' + e.getFullYear();
      return 'Semana del ' + s.getDate() + ' al ' + e.getDate() + ' de ' + m[e.getMonth()] + ' de ' + e.getFullYear();
    }
    if(mode === 'month'){
      var name = m[anchor.getMonth()];
      return name.charAt(0).toUpperCase() + name.slice(1) + ' de ' + anchor.getFullYear();
    }
    if(mode === 'year') return 'Año ' + anchor.getFullYear();
    return 'Todo el historial';
  }
  function familyForProduct(id, cat){
    var p = S.getProduct ? S.getProduct(id) : null;
    if(p && p.family) return p.family;
    if(cat === 'Smash Burger' || cat === 'Rellenas') return 'Hamburguesas';
    if(id === 'papas-retro' || id === 'porcion-papas') return 'Papas';
    if(cat === 'Sodas' || cat === 'Gaseosas') return 'Bebidas';
    return 'Otros';
  }
  function getReportData(){
    var mode = reportState.mode, anchor = reportState.anchor;
    var range = reportRange(mode, anchor);
    var all = S.listClosures();
    var filtered = all.filter(function(c){
      if(mode === 'all') return true;
      var t = new Date(c.closedAt).getTime();
      if(!isFinite(t)) return false;
      return t >= range.start.getTime() && t <= range.end.getTime();
    }).sort(function(a, b){ return new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime(); });
    var sum = { sales:0, cash:0, transfer:0, discounts:0, purchases:0, purchaseCash:0, purchaseTransfer:0, orders:0, closures:filtered.length, examples:0, diff:0 };
    var pmap = {};
    filtered.forEach(function(c){
      sum.sales += Number(c.totalSales) || 0;
      sum.cash += Number(c.cashSales) || 0;
      sum.transfer += Number(c.transferSales) || 0;
      sum.discounts += Number(c.discounts) || 0;
      sum.purchases += Number(c.purchaseTotal) || 0;
      sum.purchaseCash += Number(c.purchaseCash) || 0;
      sum.purchaseTransfer += Number(c.purchaseTransfer) || 0;
      sum.orders += Number(c.ordersCount) || 0;
      sum.diff += Number(c.difference) || 0;
      if(c.example) sum.examples++;
      (Array.isArray(c.products) ? c.products : []).forEach(function(pr){
        var qty = Number(pr.qty) || 0;
        if(qty <= 0) return;
        var key = pr.id || pr.name;
        if(!pmap[key]) pmap[key] = { id: key, name: pr.name, cat: pr.cat || '', family: pr.family || familyForProduct(pr.id, pr.cat), qty: 0, total: 0 };
        pmap[key].qty += qty;
        pmap[key].total += Number(pr.total) || 0;
      });
    });
    var products = Object.keys(pmap).map(function(k){ return pmap[k]; }).sort(function(a, b){ return b.qty - a.qty || b.total - a.total; });
    var families = S.inventoryFamilies(products);
    var now = new Date();
    var canNext = mode !== 'all' && range.end.getTime() < now.getTime();
    return {
      mode: mode, anchor: anchor, range: range,
      shortLabel: reportShortLabel(mode, anchor, range),
      label: reportFullLabel(mode, anchor, range),
      closures: filtered, sum: sum, products: products, families: families,
      canNext: canNext,
      exampleTotal: all.filter(function(c){ return c.example; }).length
    };
  }
  function getMonthTop(year, month){
    var start = new Date(year, month, 1, 0, 0, 0, 0);
    var end = new Date(year, month + 1, 0, 23, 59, 59, 999);
    var closures = S.listClosures().filter(function(c){
      var t = new Date(c.closedAt).getTime();
      return isFinite(t) && t >= start.getTime() && t <= end.getTime();
    });
    var pmap = {}, units = 0, sales = 0, examples = 0;
    closures.forEach(function(c){
      if(c.example) examples++;
      (Array.isArray(c.products) ? c.products : []).forEach(function(pr){
        var qty = Number(pr.qty) || 0;
        if(qty <= 0) return;
        var key = pr.id || pr.name;
        if(!pmap[key]) pmap[key] = { id: pr.id || '', name: pr.name || 'Producto', cat: pr.cat || '', family: pr.family || familyForProduct(pr.id, pr.cat), qty: 0, total: 0 };
        var tot = Number(pr.total);
        if(!isFinite(tot)) tot = qty * (Number(pr.price) || 0);
        pmap[key].qty += qty;
        pmap[key].total += tot;
        units += qty;
        sales += tot;
      });
    });
    var products = Object.keys(pmap).map(function(k){ return pmap[k]; }).sort(function(a, b){
      return b.qty - a.qty || b.total - a.total || String(a.name).localeCompare(String(b.name));
    });
    var mn = monthNames();
    var label = mn[month].charAt(0).toUpperCase() + mn[month].slice(1) + ' de ' + year;
    return { year: year, month: month, label: label, closures: closures.length, examples: examples, products: products, top: products[0] || null, units: units, sales: sales };
  }

  function getFeaturedMonthTop(){
    var now = new Date();
    if(reportState.mode === 'month'){
      return { data: getMonthTop(reportState.anchor.getFullYear(), reportState.anchor.getMonth()), inCourse: false };
    }
    return { data: getMonthTop(now.getFullYear(), now.getMonth()), inCourse: true };
  }

  function monthTopProductThumb(pr){
    var p = S.getProduct ? S.getProduct(pr.id) : null;
    if(p && p.img) return '<img src="' + esc(p.img) + '" alt="" draggable="false">';
    var drink = p ? (p.group === 'sodas' || p.group === 'gaseosas') : /^(soda|gas)/.test(pr.id || '');
    return '<span class="mt-emoji" aria-hidden="true">' + (drink ? '🥤' : '🍔') + '</span>';
  }

  function monthTopHtml(){
    var f = getFeaturedMonthTop();
    var mt = f.data;
    var periodNote = f.inCourse ? ' · mes en curso' : '';
    var head = '<div class="mt-head">' +
      '<div><span class="mt-kicker">🏆 Producto más vendido del mes</span><b class="mt-period">' + esc(mt.label) + periodNote + '</b></div>' +
      (mt.top ? '<span class="mt-badge">' + mt.top.qty + ' und. vendidas</span>' : '') +
    '</div>';
    if(!mt.top){
      return head + '<div class="mt-empty">Todavía no hay ventas guardadas en ' + esc(mt.label) + '. Cuando cierres caja con pedidos entregados, aquí verás el producto que más se vende en el mes.' +
        (f.inCourse ? ' En la pestaña <b>Mes</b> puedes consultar otro mes.' : '') + '</div>';
    }
    var share = mt.units ? Math.round(mt.top.qty / mt.units * 100) : 0;
    var main = '<div class="mt-main">' +
      '<div class="mt-thumb">' + monthTopProductThumb(mt.top) + '</div>' +
      '<div class="mt-info">' +
        '<div class="mt-rank">#1 más vendido</div>' +
        '<div class="mt-name">' + esc(mt.top.name) + '</div>' +
        '<div class="mt-meta">' + esc(mt.top.cat || mt.top.family || 'Carta') + ' · <b>' + money(mt.top.total) + '</b> en ventas</div>' +
        '<div class="mt-bar" aria-hidden="true"><i style="width:' + Math.max(4, Math.min(100, share)) + '%"></i></div>' +
        '<div class="mt-share">' + mt.top.qty + ' de ' + mt.units + ' unidades vendidas en el mes (' + share + '%) · ' + mt.closures + ' cierre' + (mt.closures === 1 ? '' : 's') + ' guardado' + (mt.closures === 1 ? '' : 's') + (mt.examples ? ' · incluye ' + mt.examples + ' de ejemplo' : '') + '</div>' +
      '</div>' +
    '</div>';
    var rest = mt.products.slice(1, 3);
    var more = rest.length ? '<div class="mt-more">' + rest.map(function(pr, i){
      return '<div class="mt-other"><span class="mt-pos">' + (i + 2) + '°</span><b>' + esc(pr.name) + '</b><span>' + pr.qty + ' und. · ' + money(pr.total) + '</span></div>';
    }).join('') + '</div>' : '';
    return head + main + more;
  }

  function diffTextShort(diff){
    var d = Number(diff) || 0;
    return d === 0 ? 'Cuadra ✓' : (d > 0 ? 'Sobran ' + money(d) : 'Faltan ' + money(-d));
  }
  function reportDocHtml(data){
    var s = data.sum;
    var rangeTxt = data.mode === 'all' ? 'Todo el historial' : (data.mode === 'day' ? S.fmtDate(data.range.start.toISOString()) : (S.fmtDate(data.range.start.toISOString()) + ' al ' + S.fmtDate(data.range.end.toISOString())));
    var meta = '<div class="doc-meta">' +
      '<div><span>Período</span><b>' + esc(data.label) + '</b></div>' +
      '<div><span>Rango</span><b>' + esc(rangeTxt) + '</b></div>' +
      '<div><span>Cierres incluidos</span><b>' + s.closures + (s.examples ? ' (' + s.examples + ' de ejemplo)' : '') + '</b></div>' +
      '<div><span>Pedidos entregados</span><b>' + s.orders + '</b></div>' +
      '<div><span>Emitido</span><b>' + esc(S.fmtDateTime(new Date().toISOString())) + '</b></div>' +
      '<div><span>Atendió</span><b>' + esc(currentUser ? currentUser.name : '—') + '</b></div>' +
    '</div>';
    var totals = '<table class="doc-totals">' +
      '<tr><td>Ventas en efectivo</td><td>' + money(s.cash) + '</td></tr>' +
      '<tr><td>Ventas por transferencia</td><td>' + money(s.transfer) + '</td></tr>' +
      '<tr><td>Descuentos aplicados</td><td>−' + money(s.discounts) + '</td></tr>' +
      '<tr class="grand"><td>Total ventas del período (netas)</td><td>' + money(s.sales) + '</td></tr>' +
      '<tr><td>Compras del período (efectivo ' + money(s.purchaseCash) + ' · transferencia ' + money(s.purchaseTransfer) + ')</td><td>−' + money(s.purchases) + '</td></tr>' +
      '<tr><td>Ventas − compras (informativo)</td><td>' + money(s.sales - s.purchases) + '</td></tr>' +
      '<tr><td>Ticket promedio por pedido</td><td>' + (s.orders ? money(s.sales / s.orders) : '$0') + '</td></tr>' +
      '<tr><td>Diferencia acumulada de cierres</td><td>' + esc(diffTextShort(s.diff)) + '</td></tr>' +
    '</table>';
    var famsHtml = docFamiliesHtml(data.products);
    var topRows = data.products.slice(0, 10).map(function(pr){
      return '<tr><td>' + esc(pr.name) + '</td><td>' + esc(pr.cat) + '</td><td class="num">' + pr.qty + '</td><td class="num">' + money(pr.total) + '</td></tr>';
    }).join('');
    var prodTable = topRows
      ? '<table class="doc-table"><thead><tr><th>Producto</th><th>Categoría</th><th class="num">Unid.</th><th class="num">Total</th></tr></thead><tbody>' + topRows + '</tbody></table>'
      : '<div class="doc-note-line">Sin productos vendidos en el período.</div>';
    var docNow = new Date();
    var docTopMonth = data.mode === 'month'
      ? getMonthTop(data.anchor.getFullYear(), data.anchor.getMonth())
      : getMonthTop(docNow.getFullYear(), docNow.getMonth());
    var docTopRows = docTopMonth.products.slice(0, 3).map(function(pr, i){
      return '<tr><td>' + (i + 1) + '° ' + esc(pr.name) + '</td><td>' + esc(pr.cat || '') + '</td><td class="num">' + pr.qty + ' und.</td><td class="num">' + money(pr.total) + '</td></tr>';
    }).join('');
    var monthTopDoc = '<div class="doc-section-title">Producto más vendido de ' + esc(docTopMonth.label) + '</div>' +
      (docTopRows
        ? '<table class="doc-table"><thead><tr><th>Producto</th><th>Categoría</th><th class="num">Unid.</th><th class="num">Ventas</th></tr></thead><tbody>' + docTopRows + '</tbody></table>'
        : '<div class="doc-note-line">Sin ventas guardadas en ' + esc(docTopMonth.label) + '.</div>');
    var closureRows = data.closures.map(function(c){
      return '<tr><td>' + esc('#' + c.number) + (c.example ? ' (ej.)' : '') + '</td><td>' + esc(S.fmtDate(c.closedAt)) + '</td><td class="num">' + money(c.totalSales) + '</td><td class="num">' + money(c.cashSales) + '</td><td class="num">' + money(c.transferSales) + '</td><td class="num">' + money(c.purchaseTotal || 0) + '</td><td>' + esc(diffTextShort(c.difference)) + '</td></tr>';
    }).join('');
    if(!closureRows) closureRows = '<tr><td colspan="7">Sin cierres guardados en el período.</td></tr>';
    var closuresHtml = '<div class="doc-section-title">Cierres incluidos</div>' +
      '<table class="doc-table"><thead><tr><th>Cierre</th><th>Fecha</th><th class="num">Ventas</th><th class="num">Efectivo</th><th class="num">Transfer.</th><th class="num">Compras</th><th>Diferencia</th></tr></thead><tbody>' + closureRows + '</tbody></table>';
    return docHeaderHtml('Reporte de ventas', esc(data.shortLabel)) + meta +
      '<div class="doc-section-title">Resumen del período</div>' + totals +
      '<div class="doc-section-title">Familias vendidas</div>' + famsHtml +
      '<div class="doc-section-title">Productos más vendidos</div>' + prodTable + monthTopDoc + closuresHtml +
      '<p class="doc-foot">Solo incluye cierres guardados. Reporte informativo DEMO sin valor fiscal.</p>';
  }
  function renderReports(){
    if(!currentShift || !currentUser) return;
    var data = getReportData();
    var s = data.sum;
    $$('.report-tab').forEach(function(btn){
      var on = btn.dataset.reportMode === data.mode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    setText('reportPeriodLabel', data.label);
    var prev = $('#reportPrevBtn'), next = $('#reportNextBtn');
    if(prev) prev.disabled = data.mode === 'all';
    if(next) next.disabled = data.mode === 'all' || !data.canNext;
    renderReportPicker(data);
    var sub = $('#reportSub');
    if(sub){
      var txt = 'Solo se suman los <b>cierres guardados</b> (turnos cerrados). El turno abierto actual no está incluido.';
      if(s.examples) txt += ' Este período incluye <b>' + s.examples + '</b> cierre' + (s.examples === 1 ? '' : 's') + ' de ejemplo.';
      if(!s.closures) txt += ' No hay cierres guardados en este período.';
      sub.innerHTML = txt;
    }
    var cards = $('#reportCards');
    if(cards){
      var avgTicket = s.orders ? money(s.sales / s.orders) : '$0';
      cards.innerHTML =
        '<div class="report-card main"><span>Ventas del período (netas)</span><b>' + money(s.sales) + '</b><small>' + s.orders + ' pedido' + (s.orders === 1 ? '' : 's') + ' · Ticket promedio ' + avgTicket + ' · Ventas − compras: ' + money(s.sales - s.purchases) + '</small></div>' +
        '<div class="report-card cash"><span>Efectivo</span><b>' + money(s.cash) + '</b><small>Transferencia: <b style="color:var(--cream);font-family:var(--body);font-size:10.5px;font-weight:700">' + money(s.transfer) + '</b></small></div>' +
        '<div class="report-card disc"><span>Descuentos</span><b>−' + money(s.discounts) + '</b><small>Ventas antes de descuentos: ' + money(s.sales + s.discounts) + '</small></div>' +
        '<div class="report-card buy"><span>Compras</span><b>−' + money(s.purchases) + '</b><small>Efectivo ' + money(s.purchaseCash) + ' · Transferencia ' + money(s.purchaseTransfer) + '</small></div>' +
        '<div class="report-card"><span>Cierres de caja</span><b>' + s.closures + '</b><small>' + (s.examples ? s.examples + ' de ejemplo · ' : '') + 'Diferencia acumulada: ' + diffTextShort(s.diff) + '</small></div>' +
        '<div class="report-card"><span>Promedio por cierre</span><b>' + (s.closures ? money(s.sales / s.closures) : '$0') + '</b><small>Ventas netas ÷ cierres del período</small></div>';
    }
    var monthTopEl = $('#reportMonthTop');
    if(monthTopEl) monthTopEl.innerHTML = monthTopHtml();
    var famEl = $('#reportFamilies');
    if(famEl) famEl.innerHTML = data.families.map(function(f){ return '<div class="report-fam">' + esc(f.name) + '<b>' + f.qty + '</b> und.</div>'; }).join('');
    var prodEl = $('#reportProducts');
    if(prodEl){
      if(!data.products.length) prodEl.innerHTML = '<div class="report-empty">Sin productos vendidos en el período.</div>';
      else prodEl.innerHTML = data.products.slice(0, 6).map(function(pr){ return '<div class="report-prod"><b>' + esc(pr.name) + '</b><span>' + pr.qty + ' und. · ' + money(pr.total) + '</span></div>'; }).join('');
    }
    var listEl = $('#reportList');
    if(listEl){
      if(!data.closures.length){
        listEl.innerHTML = '<div class="report-empty">No hay cierres guardados en este período.' + (data.exampleTotal ? ' Puedes cargar cierres de ejemplo para ver cómo se ve el reporte.' : ' Cierra una caja para empezar a acumular ventas.') + '</div>';
      } else {
        listEl.innerHTML = data.closures.map(function(c){
          var hasInv = Array.isArray(c.invoices) && c.invoices.length > 0;
          return '<div class="report-row">' +
            '<div class="rr-main"><span class="rr-code">Cierre #' + esc(c.number) + '</span><span class="rr-title">' + money(c.totalSales) + (c.example ? ' · ejemplo' : '') + '</span>' +
              '<span class="rr-sub">' + esc(S.fmtDateTime(c.closedAt)) + ' · ' + esc(c.closedByName || c.closedBy || '—') +
              '<br>Efectivo ' + money(c.cashSales) + ' · Transferencia ' + money(c.transferSales) + ' · Compras ' + money(c.purchaseTotal || 0) + ' · ' + diffTextShort(c.difference) + '</span></div>' +
            '<div class="rr-actions"><button type="button" class="btn btn-ghost btn-sm" data-report-closure="' + esc(c.number) + '">🖨 Cierre</button>' +
              (hasInv ? '<button type="button" class="btn btn-ghost btn-sm" data-report-invoices="' + esc(c.number) + '">🧾 Facturas</button>' : '') +
            '</div>' +
          '</div>';
        }).join('');
      }
    }
    var exBtn = $('#reportsExampleBtn'), clrBtn = $('#reportsClearExampleBtn');
    if(exBtn) exBtn.hidden = !(isAdmin() && data.exampleTotal === 0);
    if(clrBtn) clrBtn.hidden = !(isAdmin() && data.exampleTotal > 0);
  }
  function syncReportPickerToAnchor(){
    var a = reportState.anchor || new Date();
    reportState.calMonth = new Date(a.getFullYear(), a.getMonth(), 1);
    reportState.pickerYear = a.getFullYear();
  }
  function renderReportPicker(data){
    var el = $('#reportPicker');
    if(!el) return;
    var mode = reportState.mode;
    if(mode === 'all'){ el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    var now = new Date();
    var todayEnd = endOfDay(now).getTime();
    var todayStart = startOfDay(now).getTime();
    if(mode === 'day' || mode === 'week'){
      var cal = reportState.calMonth || new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth(), 1);
      var cy = cal.getFullYear(), cm = cal.getMonth();
      var firstDow = (new Date(cy, cm, 1).getDay() + 6) % 7;
      var daysInMonth = new Date(cy, cm + 1, 0).getDate();
      var anchorDay = startOfDay(reportState.anchor).getTime();
      var cells = '';
      for(var i = 0; i < firstDow; i++) cells += '<span class="cal-empty" aria-hidden="true"></span>';
      for(var d = 1; d <= daysInMonth; d++){
        var dt = new Date(cy, cm, d);
        var t = dt.getTime();
        var cls = 'cal-day';
        if(t === anchorDay) cls += ' is-selected';
        if(mode === 'week' && t >= data.range.start.getTime() && t <= data.range.end.getTime() && t !== anchorDay) cls += ' in-range';
        if(t === todayStart) cls += ' is-today';
        var isFuture = t > todayEnd;
        cells += '<button type="button" class="' + cls + '" data-cal-day="' + cy + '-' + String(cm + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0') + '"' +
          (isFuture ? ' disabled' : '') + ' aria-label="' + d + '">' + d + '</button>';
      }
      var mn = monthNames();
      var calTitle = mn[cm].charAt(0).toUpperCase() + mn[cm].slice(1) + ' de ' + cy;
      var canNextMonth = (cy < now.getFullYear() || (cy === now.getFullYear() && cm < now.getMonth()));
      el.innerHTML = '<div class="report-picker-panel">' +
        '<div class="cal-head">' +
          '<button type="button" class="icon-btn" data-cal-nav="-1" aria-label="Mes anterior">‹</button>' +
          '<b>' + esc(calTitle) + '</b>' +
          '<button type="button" class="icon-btn" data-cal-nav="1" aria-label="Mes siguiente"' + (canNextMonth ? '' : ' disabled') + '>›</button>' +
        '</div>' +
        '<div class="cal-weekdays" aria-hidden="true"><span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span></div>' +
        '<div class="cal-grid">' + cells + '</div>' +
        '<p class="cal-hint">' + (mode === 'day' ? 'Toca un día para ver ese día.' : 'Toca un día para ver su semana (lunes a domingo).') + '</p>' +
      '</div>';
      return;
    }
    if(mode === 'month'){
      var py = reportState.pickerYear || reportState.anchor.getFullYear();
      var shortMonths = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
      var mcells = '';
      for(var mi = 0; mi < 12; mi++){
        var futureM = (py > now.getFullYear()) || (py === now.getFullYear() && mi > now.getMonth());
        var selectedM = (py === reportState.anchor.getFullYear() && mi === reportState.anchor.getMonth());
        mcells += '<button type="button" class="month-btn' + (selectedM ? ' active' : '') + '" data-month-pick="' + mi + '"' + (futureM ? ' disabled' : '') + '>' + shortMonths[mi] + '</button>';
      }
      var canNextYear = py < now.getFullYear();
      el.innerHTML = '<div class="report-picker-panel">' +
        '<div class="cal-head">' +
          '<button type="button" class="icon-btn" data-month-year="-1" aria-label="Año anterior">‹</button>' +
          '<b>' + py + '</b>' +
          '<button type="button" class="icon-btn" data-month-year="1" aria-label="Año siguiente"' + (canNextYear ? '' : ' disabled') + '>›</button>' +
        '</div>' +
        '<div class="month-grid">' + mcells + '</div>' +
        '<p class="cal-hint">Elige el mes que quieres consultar.</p>' +
      '</div>';
      return;
    }
    if(mode === 'year'){
      var yNow = now.getFullYear();
      var minY = yNow - 5;
      S.listClosures().forEach(function(c){ var y = new Date(c.closedAt).getFullYear(); if(isFinite(y) && y < minY) minY = y; });
      var opts = '';
      for(var yy = yNow; yy >= minY; yy--){
        opts += '<option value="' + yy + '"' + (yy === reportState.anchor.getFullYear() ? ' selected' : '') + '>' + yy + '</option>';
      }
      el.innerHTML = '<div class="report-picker-panel report-picker-year">' +
        '<label>Año <select id="reportYearSelect" aria-label="Elegir año">' + opts + '</select></label>' +
        '<p class="cal-hint">Elige el año que quieres consultar.</p>' +
      '</div>';
    }
  }
  function openReportsModal(){
    if(!currentShift || !currentUser) return;
    reportState.mode = 'day';
    reportState.anchor = new Date();
    syncReportPickerToAnchor();
    renderReports();
    openModalEl('#reportsModal');
  }
  function findClosureByNumber(num){
    var c = null;
    S.listClosures().forEach(function(x){ if(x.number === Number(num)) c = x; });
    return c;
  }

  // ===== Correos a clientes y suscriptores (DEMO LOCAL) =====
  function updateEmailsCount(){
    var n = S.listEmails().length;
    var el = $('#emailsCount');
    if(el){
      el.textContent = n > 99 ? '99+' : String(n);
      el.hidden = n === 0;
    }
  }
  function setKnownEmails(){
    knownEmailIds = new Set(S.listEmails().map(function(e){ return e.id; }));
    updateEmailsCount();
  }
  function checkNewEmails(){
    var emails = S.listEmails();
    var newOnes = emails.filter(function(e){ return !knownEmailIds.has(e.id); });
    newOnes.forEach(function(e){ knownEmailIds.add(e.id); });
    updateEmailsCount();
    if(newOnes.length && isAppVisible()){
      var e0 = newOnes[0];
      showAlert('📧 Aviso por correo generado para ' + e0.to + ' · ' + (e0.kind === 'enviado' ? 'pedido enviado' : 'pedido listo'));
    }
    if($('#emailsModal') && $('#emailsModal').classList.contains('show')) renderEmailsModal();
  }
  function renderEmailsModal(){
    var emails = S.listEmails(), subs = S.listSubscribers();
    setText('emailsCountLabel', '(' + emails.length + ')');
    setText('subsCountLabel', '(' + subs.length + ')');
    var listEl = $('#emailList');
    if(listEl){
      if(!emails.length){
        listEl.innerHTML = '<div class="email-empty">Aún no se han generado avisos por correo. Cuando un pedido pase a <b>Listo</b>, aquí aparecerá el correo para el cliente (en Domicilio dice que el pedido ya fue enviado).</div>';
      } else {
        listEl.innerHTML = emails.map(function(e){
          var sent = e.kind === 'enviado';
          return '<div class="email-row">' +
            '<div class="email-head"><span class="email-kind ' + (sent ? 'sent' : 'ready') + '">' + (sent ? 'Pedido enviado' : 'Pedido listo') + '</span><b>' + esc(e.subject) + '</b></div>' +
            '<div class="email-meta">Para: <b>' + esc(e.to) + '</b> · ' + esc(S.fmtTime(e.at)) + ' · Pedido ' + esc(S.shortId(e.orderId)) + ' · Demo</div>' +
            '<div class="email-body">' + esc(e.text).replace(/\n/g, '<br>') + '</div>' +
            '<div class="email-actions"><a class="btn btn-gold btn-sm" href="' + esc(e.mailto) + '">Abrir en tu correo</a></div>' +
          '</div>';
        }).join('');
      }
    }
    var subsEl = $('#subsList');
    if(subsEl){
      if(!subs.length) subsEl.innerHTML = '<div class="subs-empty">Aún no hay suscriptores. Al hacer un pedido, el cliente puede marcar que quiere recibir promociones por correo.</div>';
      else subsEl.innerHTML = subs.map(function(x){ return '<span class="sub-chip">' + esc(x.email) + (x.name ? ' · ' + esc(x.name) : '') + '</span>'; }).join('');
    }
  }
  function openEmailsModal(){
    if(!currentShift || !currentUser) return;
    showMsg('emailsMsg', '', false);
    renderEmailsModal();
    openModalEl('#emailsModal');
  }
  function fallbackCopyText(text){
    try{
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
      return true;
    }catch(err){ return false; }
  }
  function copySubscriberEmails(){
    var subs = S.listSubscribers();
    if(!subs.length){ showMsg('emailsMsg', 'Aún no hay correos de suscriptores para copiar.', true); return; }
    var txt = subs.map(function(x){ return x.email; }).join(', ');
    var done = function(){ showMsg('emailsMsg', '✓ ' + subs.length + ' correo' + (subs.length === 1 ? '' : 's') + ' copiado' + (subs.length === 1 ? '' : 's') + '.', false); };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(txt).then(done, function(){
        if(fallbackCopyText(txt)) done(); else showMsg('emailsMsg', 'No se pudo copiar. Selecciona los correos manualmente.', true);
      });
    } else {
      if(fallbackCopyText(txt)) done(); else showMsg('emailsMsg', 'No se pudo copiar. Selecciona los correos manualmente.', true);
    }
  }

  // ===== Compras del turno =====
  function renderPurchases(){
    var listEl = $('#purchasesList'), totEl = $('#purchasesTotals');
    if(!listEl || !totEl) return;
    var purchases = S.getShiftPurchases();
    if(!purchases.length){
      listEl.innerHTML = '<div class="purchase-empty">Aún no has registrado compras en este turno. Escribe arriba qué compraste y su costo.</div>';
    } else {
      var admin = isAdmin();
      listEl.innerHTML = purchases.slice().sort(function(a, b){ return new Date(b.at).getTime() - new Date(a.at).getTime(); }).map(function(p){
        var isTr = p.method === 'Transferencia';
        return '<div class="purchase-row" data-purchase-id="' + esc(p.id) + '">' +
          '<div class="pr-main"><span class="pr-desc">' + esc(p.desc) + '</span>' +
            '<span class="pr-sub">' + esc(S.fmtTime(p.at)) + (p.by ? ' · ' + esc(p.by) : '') + (p.note ? ' · ' + esc(p.note) : '') + '</span></div>' +
          '<span class="pr-method ' + (isTr ? 'transfer' : 'cash') + '">' + (isTr ? '📲 Transferencia' : '💵 Efectivo') + '</span>' +
          '<span class="pr-amount">' + money(p.amount) + '</span>' +
          (admin ? '<button type="button" class="pr-remove" data-purchase-remove="' + esc(p.id) + '">Quitar</button>' : '') +
        '</div>';
      }).join('');
    }
    var t = S.purchaseTotals(purchases);
    totEl.innerHTML = '<span class="ptotal-main">Total compras <b>' + money(t.total) + '</b></span>' +
      '<span>Efectivo <b>' + money(t.cash) + '</b> · Transferencia <b>' + money(t.transfer) + '</b></span>';
  }
  function openPurchasesModal(){
    if(!currentShift || !currentUser) return;
    showMsg('purchaseMsg', '', false);
    var roleNote = $('#purchasesRoleNote');
    if(roleNote) roleNote.hidden = isAdmin();
    renderPurchases();
    openModalEl('#purchasesModal');
  }
  function closePurchasesModal(){ closeModalEl('#purchasesModal'); }

  // ===== Administración de la carta (productos, precios, imágenes e ingredientes) =====
  function productIsDrinkGroup(group){
    return group === 'sodas' || group === 'gaseosas';
  }

  function productThumbHtml(p){
    if(p.img) return '<img src="' + esc(p.img) + '" alt="" draggable="false">';
    return '<span aria-hidden="true">' + (productIsDrinkGroup(p.group) ? '🥤' : '🍔') + '</span>';
  }

  function renderProductsList(){
    var box = $('#productsList');
    if(!box) return;
    var all = S.getCatalog();
    var customCount = all.filter(function(p){ return p.custom; }).length;
    var modCount = all.filter(function(p){ return p.modified; }).length;
    setText('productsSummary', all.length + ' productos en la carta' + (modCount ? ' · ' + modCount + ' con cambios' : '') + (customCount ? ' · ' + customCount + ' agregados por ti' : '') + '. Toca “Editar” para cambiar precio, foto, nombre o ingredientes.');
    var html = '';
    S.CAT_ORDER.forEach(function(cat){
      var list = all.filter(function(p){ return p.cat === cat; });
      if(!list.length) return;
      html += '<section class="pcat"><div class="pcat-title">' + esc(cat) + ' <span>' + list.length + '</span></div><div class="pgrid">' +
        list.map(function(p){
          var tags = '';
          if(p.custom) tags += '<span class="prow-tag new">Nuevo</span>';
          else if(p.modified) tags += '<span class="prow-tag mod">Modificado</span>';
          var ing = (p.ingredients || []).length;
          var meta = esc(productIsDrinkGroup(p.group) ? 'Bebida' : (ing ? ing + ' ingrediente' + (ing === 1 ? '' : 's') : 'Sin ingredientes'));
          if(p.badge) meta += ' · ' + esc(p.badge);
          return '<div class="prow' + (p.custom ? ' is-custom' : '') + '" data-pid="' + esc(p.id) + '">' +
            '<div class="prow-thumb">' + productThumbHtml(p) + '</div>' +
            '<div class="prow-main">' +
              '<div class="prow-top"><b>' + esc(p.name) + '</b><span class="prow-price">' + money(p.price) + '</span></div>' +
              '<div class="prow-meta">' + tags + '<span>' + meta + '</span></div>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-product-edit="' + esc(p.id) + '">Editar</button>' +
          '</div>';
        }).join('') +
      '</div></section>';
    });
    box.innerHTML = html || '<p class="form-hint">La carta está vacía. Agrega tu primer producto.</p>';
  }

  function showProductsListView(){
    var lv = $('#productsListView'), fv = $('#productFormView');
    if(lv) lv.hidden = false;
    if(fv) fv.hidden = true;
    renderProductsList();
  }

  function renderPairOptions(selectedId){
    var sel = $('#pfPair');
    if(!sel) return;
    var drinks = S.getCatalog().filter(function(p){ return p.group === 'sodas' || p.group === 'gaseosas'; });
    sel.innerHTML = '<option value="">Sin bebida sugerida</option>' + drinks.map(function(p){
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + money(p.price) + '</option>';
    }).join('');
    sel.value = selectedId || '';
    if(sel.selectedIndex < 0) sel.value = '';
  }

  function renderProductIngredients(list){
    var box = $('#pfIngredients');
    if(!box) return;
    var arr = Array.isArray(list) ? list : [];
    if(!arr.length){
      box.innerHTML = '<p class="pf-ing-empty">Aún no hay ingredientes. Escribe uno abajo y pulsa “Agregar ingrediente”.</p>';
      return;
    }
    box.innerHTML = arr.map(function(ing, i){
      return '<div class="pf-ing-row">' +
        '<input type="text" class="pf-ing" maxlength="60" value="' + esc(ing) + '" placeholder="Ej: Queso cheddar" aria-label="Ingrediente ' + (i + 1) + '">' +
        '<button type="button" class="pf-ing-del" data-ing-remove="' + i + '" aria-label="Quitar ingrediente">×</button>' +
      '</div>';
    }).join('');
  }

  function updateProductImageUI(){
    var img = $('#pfImgPreview'), wrap = $('#pfImgPreviewWrap'), clear = $('#pfImageClear');
    var url = productForm.imageData || '';
    var group = ($('#pfGroup') || {}).value || 'smash';
    var isDrink = productIsDrinkGroup(group);
    if(img){
      if(url) img.src = url; else img.removeAttribute('src');
    }
    if(wrap) wrap.classList.toggle('has-img', !!url);
    if(clear) clear.hidden = !(url && isDrink);
    var hint = $('#pfImgHint');
    if(hint){
      hint.textContent = isDrink
        ? 'En bebidas la foto es opcional: en la carta se listan como filas con nombre y precio (si subes una, se ve como miniatura).'
        : 'Obligatoria para platos y extras: se muestra en la carta del cliente como las demás fotos. JPG, PNG o WEBP; se ajusta y se guarda en este navegador.';
    }
  }

  function toggleProductDishFacts(){
    var group = ($('#pfGroup') || {}).value || 'smash';
    var dish = $('#pfDishFacts');
    if(dish) dish.hidden = productIsDrinkGroup(group);
    updateProductImageUI();
  }

  function showProductForm(mode, id){
    var lv = $('#productsListView'), fv = $('#productFormView');
    if(!lv || !fv) return;
    showMsg('productFormError', '', true);
    showMsg('productFormMsg', '', false);
    showMsg('pfImgMsg', '', false);
    showMsg('pfIngMsg', '', false);
    showMsg('productsMsg', '', false);
    var form = $('#productForm');
    if(form) form.reset();
    productDeleteArmed = false; clearTimeout(productDeleteTimer);
    if($('#pfDelete')) $('#pfDelete').textContent = '🗑 Eliminar producto';
    productForm.imageData = '';
    productForm.editingId = null;
    productForm.isCustom = false;
    if(mode === 'edit' && id){
      var p = S.getProduct(id);
      if(!p){ showMsg('productsMsg', 'Producto no encontrado.', true); return; }
      productForm.editingId = p.id;
      productForm.isCustom = !!p.custom;
      productForm.imageData = p.img || '';
      if($('#pfName')) $('#pfName').value = p.name || '';
      if($('#pfPrice')) $('#pfPrice').value = p.price ? Number(p.price).toLocaleString('es-CO') : '';
      if($('#pfGroup')) $('#pfGroup').value = p.group || 'smash';
      if($('#pfBadge')) $('#pfBadge').value = p.badge || '';
      if($('#pfDesc')) $('#pfDesc').value = p.desc || '';
      if($('#pfPortion')) $('#pfPortion').value = p.portion || '';
      if($('#pfTime')) $('#pfTime').value = p.time || '';
      renderPairOptions(p.pair || '');
      renderProductIngredients(p.ingredients || []);
      setText('productFormTitle', 'Editar producto');
      setText('productFormKicker', p.custom ? 'Producto agregado por ti' : 'Producto de la carta original');
      if($('#pfDelete')) $('#pfDelete').hidden = !p.custom;
      if($('#pfRestore')) $('#pfRestore').hidden = !(p.modified && !p.custom);
    } else {
      productForm.isCustom = true;
      if($('#pfGroup')) $('#pfGroup').value = 'smash';
      if($('#pfPortion')) $('#pfPortion').value = '1 persona';
      if($('#pfTime')) $('#pfTime').value = '10–15 min';
      renderPairOptions('');
      renderProductIngredients([]);
      setText('productFormTitle', 'Agregar producto');
      setText('productFormKicker', 'Nuevo producto para la carta');
      if($('#pfDelete')) $('#pfDelete').hidden = true;
      if($('#pfRestore')) $('#pfRestore').hidden = true;
    }
    if($('#pfImage')) $('#pfImage').value = '';
    toggleProductDishFacts();
    lv.hidden = true;
    fv.hidden = false;
    var body = document.querySelector('#productsModal .panel-modal-body');
    if(body) body.scrollTop = 0;
    setTimeout(function(){ var n = $('#pfName'); if(n && !fv.hidden) n.focus(); }, 60);
  }

  function openProductsModal(){
    if(!isAdmin()){ showAlert('🔒 Solo el administrador puede editar productos y precios.'); return; }
    var lv = $('#productsListView'), fv = $('#productFormView');
    if(lv) lv.hidden = false;
    if(fv) fv.hidden = true;
    showMsg('productsMsg', '', false);
    renderProductsList();
    openModalEl('#productsModal');
  }

  function closeProductsModal(){
    productDeleteArmed = false; clearTimeout(productDeleteTimer);
    productResetArmed = false; clearTimeout(productResetTimer);
    closeModalEl('#productsModal');
  }

  function compressProductImage(file, cb){
    if(!file){ cb('Elige una imagen.'); return; }
    if(!/^image\//.test(file.type || '')){ cb('Elige una imagen en JPG, PNG o WEBP.'); return; }
    if(file.size > 10 * 1024 * 1024){ cb('La imagen es muy pesada (máximo 10 MB).'); return; }
    var reader = new FileReader();
    reader.onerror = function(){ cb('No se pudo leer la imagen. Intenta con otra.'); };
    reader.onload = function(){
      var img = new Image();
      img.onerror = function(){ cb('Ese archivo no parece una imagen válida.'); };
      img.onload = function(){
        try{
          var max = 900;
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if(!w || !h){ cb('La imagen no es válida.'); return; }
          var scale = Math.min(1, max / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement('canvas');
          canvas.width = cw; canvas.height = ch;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#120c08';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          var out = canvas.toDataURL('image/jpeg', 0.82);
          if(out.length > 700000) out = canvas.toDataURL('image/jpeg', 0.68);
          if(out.length > 1500000){ cb('La imagen sigue siendo muy pesada. Usa una foto más pequeña.'); return; }
          cb(null, out);
        }catch(err){ cb('No se pudo procesar la imagen.'); }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  function addIngredientFromInput(){
    var inp = $('#pfNewIng');
    var val = inp ? inp.value.trim() : '';
    if(!val){ showMsg('pfIngMsg', 'Escribe el ingrediente que quieres agregar.', true); if(inp) inp.focus(); return; }
    var current = $$('#pfIngredients .pf-ing').map(function(x){ return x.value; });
    if(current.some(function(x){ return x.trim().toLowerCase() === val.toLowerCase(); })){
      showMsg('pfIngMsg', 'Ese ingrediente ya está en la lista.', true);
      return;
    }
    current.push(val);
    renderProductIngredients(current);
    if(inp){ inp.value = ''; inp.focus(); }
    showMsg('pfIngMsg', '', false);
  }

  // ===== Configuración del negocio: marca, logo, métodos de pago y cuentas/llaves =====
  function settingsAccountsCopy(){
    return (settingsForm.accounts || []).map(function(a){ return Object.assign({}, a); });
  }

  function collectSettingsAccountsFromDom(){
    return $$('#accountsList .account-card').map(function(card){
      return {
        id: card.dataset.accId || '',
        bank: (card.querySelector('[data-acc-bank]') || {}).value || '',
        type: (card.querySelector('[data-acc-type]') || {}).value || 'Llave',
        number: (card.querySelector('[data-acc-number]') || {}).value || '',
        holder: (card.querySelector('[data-acc-holder]') || {}).value || '',
        note: (card.querySelector('[data-acc-note]') || {}).value || ''
      };
    });
  }

  function renderSettingsAccounts(list){
    var box = $('#accountsList');
    if(!box) return;
    var arr = Array.isArray(list) ? list : [];
    if(!arr.length){
      box.innerHTML = '<div class="account-empty">No hay cuentas ni llaves. Agrega al menos una si vas a dejar activo el pago por transferencia.</div>';
      return;
    }
    var types = ['Llave', 'Cuenta de ahorros', 'Cuenta corriente', 'Nequi', 'Daviplata', 'Bre-B', 'Otro'];
    box.innerHTML = arr.map(function(a, i){
      var ts = types.slice();
      if(a.type && ts.indexOf(a.type) < 0) ts.push(a.type);
      var opts = ts.map(function(t){ return '<option value="' + esc(t) + '"' + (a.type === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('');
      return '<div class="account-card" data-acc-id="' + esc(a.id || '') + '">' +
        '<div class="account-card-head"><b>Cuenta o llave #' + (i + 1) + '</b><button type="button" class="account-del" data-account-remove="' + i + '">Quitar</button></div>' +
        '<div class="pf-grid acc-grid">' +
          '<label>Banco o entidad<input type="text" class="acc-bank" data-acc-bank maxlength="40" value="' + esc(a.bank || '') + '" placeholder="Ej: Bancolombia, Nequi, Daviplata"></label>' +
          '<label>Tipo<select class="acc-type" data-acc-type>' + opts + '</select></label>' +
          '<label>Número de cuenta o llave<input type="text" class="acc-number" data-acc-number maxlength="50" value="' + esc(a.number || '') + '" placeholder="Ej: 316 465 7690"></label>' +
          '<label>Titular<input type="text" class="acc-holder" data-acc-holder maxlength="60" value="' + esc(a.holder || '') + '" placeholder="Nombre del titular"></label>' +
          '<label class="acc-note-field">Nota (opcional)<input type="text" maxlength="90" data-acc-note value="' + esc(a.note || '') + '" placeholder="Ej: Enviar comprobante"></label>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function updateSettingsLogoPreview(){
    var img = $('#setLogoPreview');
    if(!img) return;
    img.src = settingsForm.logoData || 'assets/logo.png';
    var resetBtn = $('#setLogoReset');
    if(resetBtn) resetBtn.disabled = !settingsForm.logoData;
  }

  function renderSettingsForm(){
    var st = S.getSettings ? S.getSettings() : brandInfo();
    var map = { setName:'name', setTagline:'tagline', setLocation:'location', setHeroSlogan:'heroSlogan', setAddress:'address', setWhatsapp:'whatsapp' };
    Object.keys(map).forEach(function(id){
      var el = document.getElementById(id);
      if(el) el.value = st[map[id]] || '';
    });
    if($('#setPayCash')) $('#setPayCash').checked = !!(st.payment && st.payment.cash);
    if($('#setPayTransfer')) $('#setPayTransfer').checked = !!(st.payment && st.payment.transfer);
    settingsForm.logoData = st.logo || '';
    settingsForm.accounts = (st.accounts || []).map(function(a){ return Object.assign({}, a); });
    if($('#setLogoFile')) $('#setLogoFile').value = '';
    renderSettingsAccounts(settingsForm.accounts);
    updateSettingsLogoPreview();
    showMsg('settingsError', '', true);
    showMsg('settingsMsg', '', false);
    showMsg('setLogoMsg', '', false);
    showMsg('accountsMsg', '', false);
  }

  function openSettingsModal(){
    if(!isAdmin()){ showAlert('🔒 Solo el administrador puede cambiar la configuración del negocio.'); return; }
    settingsForm.resetArmed = false;
    clearTimeout(settingsForm.resetTimer);
    var rst = $('#settingsResetBtn');
    if(rst) rst.textContent = '↺ Restaurar demo original';
    renderSettingsForm();
    openModalEl('#settingsModal');
  }

  function closeSettingsModal(){
    settingsForm.resetArmed = false;
    clearTimeout(settingsForm.resetTimer);
    closeModalEl('#settingsModal');
  }

  function compressLogoImage(file, cb){
    if(!file){ cb('Elige una imagen.'); return; }
    if(!/^image\//.test(file.type || '')){ cb('Elige una imagen en PNG, JPG o WEBP.'); return; }
    if(file.size > 8 * 1024 * 1024){ cb('La imagen es muy pesada (máximo 8 MB).'); return; }
    var keepAlpha = /png|webp/i.test(file.type || '');
    var reader = new FileReader();
    reader.onerror = function(){ cb('No se pudo leer la imagen. Intenta con otra.'); };
    reader.onload = function(){
      var img = new Image();
      img.onerror = function(){ cb('Ese archivo no parece una imagen válida.'); };
      img.onload = function(){
        try{
          var maxW = 700, maxH = 420;
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if(!w || !h){ cb('La imagen no es válida.'); return; }
          var scale = Math.min(1, maxW / w, maxH / h);
          var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement('canvas');
          canvas.width = cw; canvas.height = ch;
          var ctx = canvas.getContext('2d');
          if(!keepAlpha){ ctx.fillStyle = '#120c08'; ctx.fillRect(0, 0, cw, ch); }
          ctx.drawImage(img, 0, 0, cw, ch);
          var out = keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.9);
          if(keepAlpha && out.length > 700000){
            try{
              var webp = canvas.toDataURL('image/webp', 0.9);
              if(webp.indexOf('data:image/webp') === 0) out = webp;
            }catch(err){}
          }
          if(out.length > 1500000){ cb('El logo sigue siendo muy pesado. Usa una imagen más pequeña.'); return; }
          cb(null, out);
        }catch(err){ cb('No se pudo procesar la imagen.'); }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  // ===== Historial de cambios (bitácora de solo lectura) =====
  var AUDIT_FILTERS = [
    { id:'all', label:'Todo' },
    { id:'producto', label:'Productos' },
    { id:'negocio', label:'Negocio y pagos' },
    { id:'usuario', label:'Usuarios' },
    { id:'descuento', label:'Descuentos' },
    { id:'pedido', label:'Pedidos' },
    { id:'pago', label:'Pagos' },
    { id:'compra', label:'Compras' },
    { id:'caja', label:'Caja y cierres' },
    { id:'reporte', label:'Reportes' },
    { id:'sistema', label:'Sistema' }
  ];
  var auditState = { filter:'all' };

  function auditKindLabel(kind){
    for(var i = 0; i < AUDIT_FILTERS.length; i++){ if(AUDIT_FILTERS[i].id === kind) return AUDIT_FILTERS[i].label; }
    return kind || 'Sistema';
  }
  function auditFiltered(){
    var all = S.listAudit ? S.listAudit() : [];
    if(auditState.filter === 'all') return { all: all, list: all };
    return { all: all, list: all.filter(function(a){ return a.kind === auditState.filter; }) };
  }
  function renderAuditModal(){
    var box = $('#auditList');
    if(!box) return;
    var data = auditFiltered(), all = data.all, list = data.list;
    var filtersEl = $('#auditFilters');
    if(filtersEl){
      filtersEl.innerHTML = AUDIT_FILTERS.map(function(f){
        var count = f.id === 'all' ? all.length : all.filter(function(a){ return a.kind === f.id; }).length;
        var on = auditState.filter === f.id;
        return '<button type="button" class="chip audit-chip' + (on ? ' active' : '') + '" data-audit-filter="' + f.id + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '">' + esc(f.label) + ' <b>' + count + '</b></button>';
      }).join('');
    }
    var sum = 'Bitácora: ' + all.length + ' registro' + (all.length === 1 ? '' : 's') + ' en total · mostrando ' + list.length + (auditState.filter === 'all' ? '' : ' en “' + auditKindLabel(auditState.filter) + '”') + '. Solo lectura: no se puede borrar desde la app.';
    setText('auditSummary', sum);
    if(!list.length){
      box.innerHTML = '<div class="audit-empty">No hay registros en esta categoría. Las modificaciones, pedidos, pagos, compras y cierres se irán registrando aquí con fecha y hora.</div>';
      return;
    }
    box.innerHTML = list.map(function(a){
      var kind = AUTH_SAFE_KIND(a.kind);
      return '<div class="audit-row">' +
        '<div class="audit-row-head">' +
          '<span class="audit-kind k-' + kind + '">' + esc(auditKindLabel(a.kind)) + '</span>' +
          '<b class="audit-action">' + esc(a.action || 'Cambio') + '</b>' +
          '<span class="audit-at">' + esc(S.fmtDateTime(a.at)) + '</span>' +
        '</div>' +
        '<div class="audit-detail">' + esc(a.detail || '') + '</div>' +
        '<div class="audit-by">por <b>' + esc(a.by || 'Sistema') + '</b>' + (a.id ? ' · <span>' + esc(a.id) + '</span>' : '') + '</div>' +
      '</div>';
    }).join('');
  }
  function AUTH_SAFE_KIND(kind){
    var k = String(kind || 'sistema');
    for(var i = 0; i < AUDIT_FILTERS.length; i++){ if(AUDIT_FILTERS[i].id === k) return k; }
    return 'sistema';
  }
  function openAuditModal(){
    if(!isAdmin()){ showAlert('🔒 Solo el administrador puede ver el historial de cambios.'); return; }
    auditState.filter = 'all';
    renderAuditModal();
    openModalEl('#auditModal');
  }
  function closeAuditModal(){ closeModalEl('#auditModal'); }
  function auditDocHtml(){
    var data = auditFiltered(), all = data.all, list = data.list;
    var rows = list.map(function(a){
      return '<tr><td>' + esc(S.fmtDateTime(a.at)) + '</td><td>' + esc(auditKindLabel(a.kind)) + '</td><td>' + esc(a.action || '') + '</td><td>' + esc(a.detail || '') + '</td><td>' + esc(a.by || 'Sistema') + '</td></tr>';
    }).join('');
    if(!rows) rows = '<tr><td colspan="5">Sin registros en esta categoría.</td></tr>';
    var meta = '<div class="doc-meta">' +
      '<div><span>Filtro</span><b>' + esc(auditState.filter === 'all' ? 'Todo el historial' : auditKindLabel(auditState.filter)) + '</b></div>' +
      '<div><span>Registros</span><b>' + list.length + ' de ' + all.length + '</b></div>' +
      '<div><span>Emitido</span><b>' + esc(S.fmtDateTime(new Date().toISOString())) + '</b></div>' +
      '<div><span>Atendió</span><b>' + esc(currentUser ? currentUser.name : '—') + '</b></div>' +
    '</div>';
    return docHeaderHtml('Historial de cambios', 'Bitácora') + meta +
      '<div class="doc-section-title">Registro cronológico (más reciente primero)</div>' +
      '<table class="doc-table"><thead><tr><th>Fecha y hora</th><th>Categoría</th><th>Acción</th><th>Detalle</th><th>Usuario</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="doc-foot">Bitácora de solo lectura de la demo. No se borra desde la aplicación; se conserva aunque se reinicie la demo.</p>';
  }

  // ===== Usuarios y claves =====
  function fillMe(){
    if(!currentUser) return;
    setText('meName', currentUser.name);
    setText('meRole', S.ROLE_LABELS[currentUser.role] || currentUser.role);
    setText('meUser', '@' + currentUser.username);
  }
  function renderUsersList(){
    var box = $('#usersList');
    if(!box || !currentUser || currentUser.role !== 'admin') return;
    var users = S.listUsers();
    var activeAdmins = users.filter(function(u){ return u.role === 'admin' && u.active; }).length;
    box.innerHTML = users.map(function(u){
      var isSelf = u.id === currentUser.id;
      var disableToggle = isSelf || (u.role === 'admin' && u.active && activeAdmins <= 1);
      return '<div class="user-row" data-id="' + esc(u.id) + '">' +
        '<div class="user-main">' +
          '<b>' + esc(u.name) + (isSelf ? ' <span style="display:inline;color:var(--gold);font-size:9px;letter-spacing:.08em">(tú)</span>' : '') + '</b>' +
          '<span>@' + esc(u.username) + ' · ' + esc(S.ROLE_LABELS[u.role] || u.role) + ' · ' + (u.active ? 'Activo' : 'Inactivo') + ' · desde ' + esc(S.fmtDate(u.createdAt)) + '</span>' +
        '</div>' +
        '<div class="user-actions">' +
          '<button type="button" data-uact="reset-toggle">Cambiar clave</button>' +
          '<button type="button" data-uact="toggle"' + (disableToggle ? ' disabled' : '') + '>' + (u.active ? 'Desactivar' : 'Activar') + '</button>' +
        '</div>' +
        '<form class="user-reset" data-uid="' + esc(u.id) + '" hidden autocomplete="off">' +
          '<input type="password" placeholder="Nueva clave (mín. 4)" minlength="4" required autocomplete="new-password">' +
          '<button type="submit">Guardar clave</button>' +
        '</form>' +
      '</div>';
    }).join('');
  }
  function openUsersModal(){
    if(!currentUser) return;
    fillMe();
    var adminBlock = $('#adminUsersBlock');
    if(adminBlock) adminBlock.hidden = currentUser.role !== 'admin';
    renderUsersList();
    showMsg('myPassMsg', '', false);
    showMsg('addUserMsg', '', false);
    showMsg('usersMsg', '', false);
    ['myPassForm','addUserForm'].forEach(function(id){ var f = document.getElementById(id); if(f) f.reset(); });
    openModalEl('#usersModal');
  }

  // ===== Login / apertura de caja =====
  function showLogin(){
    applyBusinessSettings();
    var loginGate = $('#loginGate'), openGate = $('#openGate'), shell = $('#appShell');
    if(loginGate) loginGate.hidden = false;
    if(openGate) openGate.hidden = true;
    if(shell) shell.hidden = true;
    closeAllModalsExceptPrint();
    var err = $('#loginError'); if(err) err.textContent = '';
    document.title = 'Iniciar sesión — Caja · ' + brandInfo().name + ' (DEMO)';
    setTimeout(function(){ var u = $('#loginUser'); if(u && !loginGate.hidden) u.focus(); }, 60);
  }
  function showOpenGate(notice){
    var loginGate = $('#loginGate'), openGate = $('#openGate'), shell = $('#appShell');
    if(loginGate) loginGate.hidden = true;
    if(shell) shell.hidden = true;
    if(openGate) openGate.hidden = false;
    closeAllModalsExceptPrint();
    if(currentUser) setText('openUserName', currentUser.name);
    var nEl = $('#openGateNotice');
    if(nEl){
      if(notice){ nEl.textContent = notice; nEl.hidden = false; }
      else { nEl.textContent = ''; nEl.hidden = true; }
    }
    var err = $('#openShiftError'); if(err) err.textContent = '';
    var input = $('#openBase'); if(input) input.value = '';
    var submit = $('#openShiftSubmit'); if(submit){ submit.disabled = false; submit.textContent = 'Abrir caja'; }
    renderOpenGateLastClosure();
    document.title = 'Abrir caja — ' + brandInfo().name + ' (DEMO)';
    setTimeout(function(){ if(input && !openGate.hidden) input.focus(); }, 80);
  }
  function enterApp(){
    if(!currentUser) return;
    var freshList = S.listUsers();
    var fresh = null;
    for(var i = 0; i < freshList.length; i++){ if(freshList[i].id === currentUser.id && freshList[i].active){ fresh = freshList[i]; break; } }
    if(!fresh){ logout('Tu usuario ya no está activo.'); return; }
    currentUser = fresh;
    currentShift = S.getShift();
    if(!currentShift){ showOpenGate(''); return; }
    var loginGate = $('#loginGate'), openGate = $('#openGate'), shell = $('#appShell');
    if(loginGate) loginGate.hidden = true;
    if(openGate) openGate.hidden = true;
    if(shell) shell.hidden = false;
    latestOrders = S.list();
    knownIds = new Set(latestOrders.map(function(o){ return o.id; }));
    firstLoad = false;
    setKnownEmails();
    renderAll(latestOrders);
  }
  function logout(message){
    try{ sessionStorage.removeItem(AUTH_KEY); }catch(err){}
    currentUser = null; currentShift = null;
    closePrintModal();
    closePayModal();
    showLogin();
    if(message){
      var err = $('#loginError');
      if(err) err.textContent = message;
    }
  }

  // ===== Eventos =====
  function bindEvents(){
    // Login
    var loginForm = $('#loginForm');
    if(loginForm){
      loginForm.addEventListener('submit', async function(e){
        e.preventDefault();
        var err = $('#loginError'), btn = $('#loginSubmit');
        if(err) err.textContent = '';
        var u = $('#loginUser').value.trim(), p = $('#loginPass').value;
        if(!u || !p){ if(err) err.textContent = 'Escribe tu usuario y tu contraseña.'; return; }
        if(btn){ btn.disabled = true; btn.textContent = 'Entrando…'; }
        var res = await S.login(u, p);
        if(btn){ btn.disabled = false; btn.textContent = 'Entrar a Caja'; }
        if(!res.ok){ if(err) err.textContent = res.error || 'No se pudo iniciar sesión.'; var pass = $('#loginPass'); if(pass){ pass.value = ''; pass.focus(); } return; }
        currentUser = res.user;
        try{ sessionStorage.setItem(AUTH_KEY, currentUser.username); }catch(err2){}
        loginForm.reset();
        if(S.getShift()){ currentShift = S.getShift(); enterApp(); }
        else { showOpenGate(''); }
      });
    }

    // Abrir caja
    var openForm = $('#openShiftForm');
    if(openForm){
      openForm.addEventListener('submit', function(e){
        e.preventDefault();
        if(!currentUser) return;
        var err = $('#openShiftError'), input = $('#openBase'), btn = $('#openShiftSubmit');
        if(err) err.textContent = '';
        if(!input.value.trim()){ if(err) err.textContent = 'Escribe la base inicial en efectivo (puede ser 0).'; input.focus(); return; }
        var base = parseMoney(input.value);
        if(btn){ btn.disabled = true; btn.textContent = 'Abriendo…'; }
        var shift = S.openShift({ openedBy: currentUser.username, openedByName: currentUser.name, base: base });
        currentShift = shift;
        if(S.getShift()) enterApp();
        showAlert('✅ Caja abierta · Base inicial ' + money(base) + ' · ' + currentUser.name);
      });
      var baseInput = $('#openBase');
      if(baseInput){
        baseInput.addEventListener('input', function(){ formatMoneyInput(baseInput); });
      }
      $$('.quick-amounts button').forEach(function(b){
        b.addEventListener('click', function(){
          var n = parseInt(b.dataset.amount || '0', 10) || 0;
          if(baseInput) baseInput.value = n.toLocaleString('es-CO');
          var err = $('#openShiftError'); if(err) err.textContent = '';
          if(baseInput) baseInput.focus();
        });
      });
    }
    var logoutOpen = $('#logoutFromOpen');
    if(logoutOpen) logoutOpen.addEventListener('click', function(){ logout(''); });

    // Barra de sesión
    var logoutBtn = $('#logoutBtn');
    if(logoutBtn) logoutBtn.addEventListener('click', function(){ logout(''); });
    var usersBtn = $('#usersBtn');
    if(usersBtn) usersBtn.addEventListener('click', openUsersModal);

    // Administración de la carta (productos)
    var productsBtn = $('#productsBtn');
    if(productsBtn) productsBtn.addEventListener('click', function(){
      if(!isAdmin()){ showAlert('🔒 Solo el administrador puede editar productos y precios.'); return; }
      openProductsModal();
    });
    var productsModal = $('#productsModal');
    if(productsModal) productsModal.addEventListener('click', function(e){ if(e.target === productsModal) closeProductsModal(); });
    var productsX = $('#productsCloseX'); if(productsX) productsX.addEventListener('click', closeProductsModal);
    var productsClose = $('#productsCloseBtn'); if(productsClose) productsClose.addEventListener('click', closeProductsModal);
    var productAddBtn = $('#productAddBtn');
    if(productAddBtn) productAddBtn.addEventListener('click', function(){
      if(!isAdmin()){ showAlert('🔒 Solo el administrador puede agregar productos.'); return; }
      showProductForm('new');
    });
    var productsListEl = $('#productsList');
    if(productsListEl) productsListEl.addEventListener('click', function(e){
      var btn = e.target.closest('button[data-product-edit]');
      if(!btn) return;
      if(!isAdmin()){ showAlert('🔒 Solo el administrador puede editar productos.'); return; }
      showProductForm('edit', btn.dataset.productEdit);
    });
    var productsResetAll = $('#productsResetAll');
    if(productsResetAll) productsResetAll.addEventListener('click', function(){
      if(!isAdmin()){ showAlert('🔒 Solo el administrador puede restaurar la carta.'); return; }
      if(!productResetArmed){
        productResetArmed = true;
        productsResetAll.textContent = '¿Seguro? Toca otra vez para restaurar';
        clearTimeout(productResetTimer);
        productResetTimer = setTimeout(function(){
          productResetArmed = false;
          productsResetAll.textContent = '↺ Restaurar carta original';
        }, 3600);
        return;
      }
      productResetArmed = false; clearTimeout(productResetTimer);
      productsResetAll.textContent = '↺ Restaurar carta original';
      S.resetCatalog(currentUser ? currentUser.name : '');
      renderProductsList();
      showMsg('productsMsg', '✓ Carta restaurada a los productos originales (se quitaron los agregados y los cambios).', false);
      showAlert('↺ Carta restaurada a la versión original');
    });
    var pfGroup = $('#pfGroup');
    if(pfGroup) pfGroup.addEventListener('change', toggleProductDishFacts);
    var pfPrice = $('#pfPrice');
    if(pfPrice) pfPrice.addEventListener('input', function(){ formatMoneyInput(pfPrice); });
    var pfImage = $('#pfImage');
    if(pfImage) pfImage.addEventListener('change', function(){
      var file = pfImage.files && pfImage.files[0];
      if(!file) return;
      showMsg('pfImgMsg', 'Procesando imagen…', false);
      compressProductImage(file, function(err, dataUrl){
        if(err){ showMsg('pfImgMsg', err, true); showMsg('productFormError', err, true); return; }
        productForm.imageData = dataUrl;
        updateProductImageUI();
        showMsg('pfImgMsg', '✓ Imagen lista: se verá en la carta del cliente.', false);
        showMsg('productFormError', '', true);
      });
    });
    var pfImageClear = $('#pfImageClear');
    if(pfImageClear) pfImageClear.addEventListener('click', function(){
      productForm.imageData = '';
      if(pfImage) pfImage.value = '';
      updateProductImageUI();
      showMsg('pfImgMsg', '', false);
    });
    var pfAddIngBtn = $('#pfAddIngBtn');
    if(pfAddIngBtn) pfAddIngBtn.addEventListener('click', addIngredientFromInput);
    var pfNewIng = $('#pfNewIng');
    if(pfNewIng) pfNewIng.addEventListener('keydown', function(e){
      if(e.key === 'Enter'){ e.preventDefault(); addIngredientFromInput(); }
    });
    var pfIngredientsEl = $('#pfIngredients');
    if(pfIngredientsEl) pfIngredientsEl.addEventListener('click', function(e){
      var del = e.target.closest('button[data-ing-remove]');
      if(!del) return;
      var idx = parseInt(del.dataset.ingRemove, 10);
      var vals = $$('#pfIngredients .pf-ing').map(function(x){ return x.value; });
      if(idx >= 0 && idx < vals.length) vals.splice(idx, 1);
      renderProductIngredients(vals);
      showMsg('pfIngMsg', '', false);
    });
    var pfCancelBtn = $('#pfCancelBtn');
    if(pfCancelBtn) pfCancelBtn.addEventListener('click', function(){
      showProductsListView();
      showMsg('productsMsg', '', false);
    });
    var productFormEl = $('#productForm');
    if(productFormEl) productFormEl.addEventListener('submit', function(e){
      e.preventDefault();
      showMsg('productFormError', '', true);
      showMsg('productFormMsg', '', false);
      if(!isAdmin()){ showMsg('productFormError', 'Solo el administrador puede modificar la carta.', true); return; }
      var nameEl = $('#pfName'), priceEl = $('#pfPrice'), groupEl = $('#pfGroup');
      var name = nameEl ? nameEl.value.trim() : '';
      var price = priceEl ? parseMoney(priceEl.value) : 0;
      if(name.length < 2){ showMsg('productFormError', 'Escribe el nombre del producto (mínimo 2 letras).', true); if(nameEl) nameEl.focus(); return; }
      if(price <= 0){ showMsg('productFormError', 'Escribe un precio mayor a 0.', true); if(priceEl) priceEl.focus(); return; }
      var group = groupEl ? groupEl.value : 'smash';
      var isDrink = productIsDrinkGroup(group);
      var img = productForm.imageData || '';
      if(!isDrink && !img){ showMsg('productFormError', 'Sube una imagen para este producto: se muestra en la carta del cliente.', true); return; }
      var ingredients = [];
      $$('#pfIngredients .pf-ing').forEach(function(inp){
        var v = String(inp.value || '').trim();
        if(v && ingredients.indexOf(v) < 0) ingredients.push(v);
      });
      var payload = {
        name: name, price: price, group: group,
        desc: $('#pfDesc') ? $('#pfDesc').value : '',
        badge: $('#pfBadge') ? $('#pfBadge').value : '',
        ingredients: ingredients, img: img,
        portion: $('#pfPortion') ? $('#pfPortion').value : '',
        time: $('#pfTime') ? $('#pfTime').value : '',
        pair: $('#pfPair') ? $('#pfPair').value : ''
      };
      var wasNew = !productForm.editingId;
      var res = wasNew ? S.addProduct(payload, currentUser ? currentUser.name : '') : S.updateProduct(productForm.editingId, payload, currentUser ? currentUser.name : '');
      if(!res || !res.ok){ showMsg('productFormError', (res && res.error) || 'No se pudo guardar el producto.', true); return; }
      showProductsListView();
      if(res.changed === false) showMsg('productsMsg', 'No hubo cambios para guardar.', false);
      else showMsg('productsMsg', wasNew ? '✓ Producto agregado. Ya aparece en la carta del cliente.' : '✓ Producto actualizado. La carta del cliente ya muestra los cambios.', false);
      showAlert(wasNew ? '✅ Producto agregado a la carta' : '✅ Carta actualizada');
    });
    var pfDelete = $('#pfDelete');
    if(pfDelete) pfDelete.addEventListener('click', function(){
      if(!isAdmin()){ showMsg('productFormError', 'Solo el administrador puede eliminar productos.', true); return; }
      if(!productForm.editingId || !productForm.isCustom) return;
      if(!productDeleteArmed){
        productDeleteArmed = true;
        pfDelete.textContent = '¿Eliminar? Toca otra vez';
        clearTimeout(productDeleteTimer);
        productDeleteTimer = setTimeout(function(){
          productDeleteArmed = false;
          pfDelete.textContent = '🗑 Eliminar producto';
        }, 3600);
        return;
      }
      productDeleteArmed = false; clearTimeout(productDeleteTimer);
      pfDelete.textContent = '🗑 Eliminar producto';
      var res = S.removeProduct(productForm.editingId, currentUser ? currentUser.name : '');
      if(!res || !res.ok){ showMsg('productFormError', (res && res.error) || 'No se pudo eliminar el producto.', true); return; }
      showProductsListView();
      showMsg('productsMsg', '✓ Producto eliminado de la carta.', false);
      showAlert('🗑 Producto eliminado de la carta');
    });
    var pfRestore = $('#pfRestore');
    if(pfRestore) pfRestore.addEventListener('click', function(){
      if(!isAdmin()){ showMsg('productFormError', 'Solo el administrador puede restaurar productos.', true); return; }
      if(!productForm.editingId || productForm.isCustom) return;
      var res = S.restoreProduct(productForm.editingId, currentUser ? currentUser.name : '');
      if(!res || !res.ok){ showMsg('productFormError', (res && res.error) || 'No se pudo restaurar el producto.', true); return; }
      showProductsListView();
      showMsg('productsMsg', '✓ Producto restaurado a la carta original.', false);
      showAlert('↺ Producto restaurado');
    });

    // Historial de cambios (bitácora)
    var auditBtn = $('#auditBtn');
    if(auditBtn) auditBtn.addEventListener('click', function(){
      if(!isAdmin()){ showAlert('🔒 Solo el administrador puede ver el historial de cambios.'); return; }
      openAuditModal();
    });
    var auditModal = $('#auditModal');
    if(auditModal) auditModal.addEventListener('click', function(e){
      if(e.target === auditModal){ closeAuditModal(); return; }
      var fbtn = e.target.closest('[data-audit-filter]');
      if(fbtn){
        auditState.filter = fbtn.dataset.auditFilter || 'all';
        renderAuditModal();
      }
    });
    var auditX = $('#auditCloseX'); if(auditX) auditX.addEventListener('click', closeAuditModal);
    var auditClose = $('#auditCloseBtn'); if(auditClose) auditClose.addEventListener('click', closeAuditModal);
    var auditPrint = $('#auditPrintBtn');
    if(auditPrint) auditPrint.addEventListener('click', function(){
      if(!isAdmin()) return;
      openPrintDoc(auditDocHtml(), 'Historial de cambios · Bitácora', DOC_HINT + ' Bitácora de solo lectura con fecha y hora.');
    });

    // Configuración del negocio (marca, logo, pagos y cuentas)
    var settingsBtn = $('#settingsBtn');
    if(settingsBtn) settingsBtn.addEventListener('click', function(){
      if(!isAdmin()){ showAlert('🔒 Solo el administrador puede cambiar la configuración del negocio.'); return; }
      openSettingsModal();
    });
    var settingsModal = $('#settingsModal');
    if(settingsModal) settingsModal.addEventListener('click', function(e){ if(e.target === settingsModal) closeSettingsModal(); });
    var settingsX = $('#settingsCloseX'); if(settingsX) settingsX.addEventListener('click', closeSettingsModal);
    var settingsCancel = $('#settingsCancelBtn'); if(settingsCancel) settingsCancel.addEventListener('click', closeSettingsModal);
    var setLogoFile = $('#setLogoFile');
    if(setLogoFile) setLogoFile.addEventListener('change', function(){
      var file = setLogoFile.files && setLogoFile.files[0];
      if(!file) return;
      showMsg('setLogoMsg', 'Procesando logo…', false);
      compressLogoImage(file, function(err, dataUrl){
        if(err){ showMsg('setLogoMsg', err, true); return; }
        settingsForm.logoData = dataUrl;
        updateSettingsLogoPreview();
        showMsg('setLogoMsg', '✓ Logo listo. Guarda los cambios para aplicarlo.', false);
      });
    });
    var setLogoReset = $('#setLogoReset');
    if(setLogoReset) setLogoReset.addEventListener('click', function(){
      settingsForm.logoData = '';
      if(setLogoFile) setLogoFile.value = '';
      updateSettingsLogoPreview();
      showMsg('setLogoMsg', 'Logo original seleccionado. Guarda los cambios para aplicarlo.', false);
    });
    var addAccountBtn = $('#addAccountBtn');
    if(addAccountBtn) addAccountBtn.addEventListener('click', function(){
      if(!isAdmin()) return;
      var current = collectSettingsAccountsFromDom();
      if(current.length >= 8){ showMsg('accountsMsg', 'Máximo 8 cuentas o llaves.', true); return; }
      current.push({ id:'', bank:'', type:'Llave', number:'', holder:'', note:'' });
      settingsForm.accounts = current;
      renderSettingsAccounts(current);
      showMsg('accountsMsg', '', false);
      var cards = $$('#accountsList .account-card');
      var last = cards[cards.length - 1];
      if(last){ var bankInput = last.querySelector('[data-acc-bank]'); if(bankInput) bankInput.focus(); }
    });
    var accountsListEl = $('#accountsList');
    if(accountsListEl) accountsListEl.addEventListener('click', function(e){
      var btn = e.target.closest('button[data-account-remove]');
      if(!btn) return;
      if(!isAdmin()) return;
      var idx = parseInt(btn.dataset.accountRemove, 10);
      var current = collectSettingsAccountsFromDom();
      if(idx >= 0 && idx < current.length) current.splice(idx, 1);
      settingsForm.accounts = current;
      renderSettingsAccounts(current);
      showMsg('accountsMsg', '', false);
    });
    var settingsResetBtn = $('#settingsResetBtn');
    if(settingsResetBtn) settingsResetBtn.addEventListener('click', function(){
      if(!isAdmin()) return;
      if(!settingsForm.resetArmed){
        settingsForm.resetArmed = true;
        settingsResetBtn.textContent = '¿Seguro? Toca otra vez';
        clearTimeout(settingsForm.resetTimer);
        settingsForm.resetTimer = setTimeout(function(){
          settingsForm.resetArmed = false;
          settingsResetBtn.textContent = '↺ Restaurar demo original';
        }, 3600);
        return;
      }
      settingsForm.resetArmed = false; clearTimeout(settingsForm.resetTimer);
      settingsResetBtn.textContent = '↺ Restaurar demo original';
      S.resetSettings(currentUser ? currentUser.name : '');
      closeSettingsModal();
      applyBusinessSettings();
      showAlert('↺ Configuración restaurada a la demo original.');
    });
    var settingsFormEl = $('#settingsForm');
    if(settingsFormEl) settingsFormEl.addEventListener('submit', function(e){
      e.preventDefault();
      if(!isAdmin()){ showMsg('settingsError', 'Solo el administrador puede cambiar la configuración.', true); return; }
      showMsg('settingsError', '', true);
      showMsg('settingsMsg', '', false);
      var payload = {
        name: ($('#setName') || {}).value || '',
        tagline: ($('#setTagline') || {}).value || '',
        location: ($('#setLocation') || {}).value || '',
        heroSlogan: ($('#setHeroSlogan') || {}).value || '',
        address: ($('#setAddress') || {}).value || '',
        whatsapp: ($('#setWhatsapp') || {}).value || '',
        logo: settingsForm.logoData || '',
        payment: { cash: !!($('#setPayCash') && $('#setPayCash').checked), transfer: !!($('#setPayTransfer') && $('#setPayTransfer').checked) },
        accounts: collectSettingsAccountsFromDom()
      };
      var res = S.saveSettings(payload, currentUser ? currentUser.name : '');
      if(!res || !res.ok){ showMsg('settingsError', (res && res.error) || 'No se pudo guardar la configuración.', true); return; }
      closeSettingsModal();
      applyBusinessSettings();
      showAlert('✅ Negocio y pagos actualizados. La carta del cliente ya muestra los cambios.');
    });

    // Botones principales
    var simulateBtn = $('#simulateBtn');
    if(simulateBtn) simulateBtn.addEventListener('click', function(){ if(!isAppVisible()) return; S.unlockAudio(); S.simulate(); });
    var invBtn = $('#inventoryBtn');
    if(invBtn) invBtn.addEventListener('click', openInventoryModal);
    var closeBtn = $('#closeShiftBtn');
    if(closeBtn) closeBtn.addEventListener('click', openCloseModal);
    var purchasesBtn = $('#purchasesBtn');
    if(purchasesBtn) purchasesBtn.addEventListener('click', openPurchasesModal);
    var purchasesModal = $('#purchasesModal');
    if(purchasesModal) purchasesModal.addEventListener('click', function(e){ if(e.target === purchasesModal) closePurchasesModal(); });
    var purchasesX = $('#purchasesCloseX'); if(purchasesX) purchasesX.addEventListener('click', closePurchasesModal);
    var purchasesClose = $('#purchasesCloseBtn'); if(purchasesClose) purchasesClose.addEventListener('click', closePurchasesModal);
    var purchaseAmount = $('#purchaseAmount');
    if(purchaseAmount) purchaseAmount.addEventListener('input', function(){ formatMoneyInput(purchaseAmount); });
    var purchaseForm = $('#purchaseForm');
    if(purchaseForm){
      purchaseForm.addEventListener('submit', function(e){
        e.preventDefault();
        if(!currentShift || !currentUser) return;
        var descEl = $('#purchaseDesc'), amountEl = $('#purchaseAmount');
        var desc = descEl ? descEl.value.trim() : '';
        var raw = amountEl ? amountEl.value.trim() : '';
        if(!desc){ showMsg('purchaseMsg', 'Escribe qué se compró.', true); if(descEl) descEl.focus(); return; }
        if(!raw || parseMoney(raw) <= 0){ showMsg('purchaseMsg', 'Escribe un costo mayor a 0.', true); if(amountEl) amountEl.focus(); return; }
        var res = S.addPurchase({ desc: desc, amount: parseMoney(raw), method: $('#purchaseMethod').value, note: $('#purchaseNote').value, by: currentUser.name });
        if(!res.ok){ showMsg('purchaseMsg', res.error || 'No se pudo agregar la compra.', true); return; }
        purchaseForm.reset();
        showMsg('purchaseMsg', '✓ Compra agregada: ' + res.purchase.desc + ' · ' + money(res.purchase.amount) + ' (' + res.purchase.method + ').', false);
        renderPurchases();
        if(descEl) descEl.focus();
      });
    }
    var purchasesListEl = $('#purchasesList');
    if(purchasesListEl){
      purchasesListEl.addEventListener('click', function(e){
        var btn = e.target.closest('button[data-purchase-remove]');
        if(!btn) return;
        if(!isAdmin()){ showMsg('purchaseMsg', 'Solo el administrador puede quitar o corregir compras.', true); return; }
        var res = S.removePurchase(btn.dataset.purchaseRemove, currentUser ? currentUser.name : '');
        if(!res.ok){ showMsg('purchaseMsg', res.error || 'No se pudo quitar la compra.', true); return; }
        showMsg('purchaseMsg', 'Compra quitada.', false);
        renderPurchases();
      });
    }

    // Filtros
    var filtersEl = $('#filters');
    if(filtersEl){
      filtersEl.addEventListener('click', function(e){
        var btn = e.target.closest('button[data-filter]');
        if(!btn) return;
        currentFilter = btn.dataset.filter;
        renderFromLatest();
      });
    }

    // Acciones de pedidos
    var ordersEl = $('#orders');
    if(ordersEl){
      ordersEl.addEventListener('click', function(e){
        var btn = e.target.closest('button[data-act]');
        if(!btn) return;
        var id = btn.dataset.id, act = btn.dataset.act;
        if(!id || !S.get(id)) return;
        if((act === 'cancelar' || act === 'reabrir') && !isAdmin()){ adminOnlyMessage(); return; }
        if(act === 'aceptar'){
          S.update(id, { status:'aceptado', acceptedBy: currentUser ? currentUser.name : '', acceptedAt: new Date().toISOString() });
          openComandaOrNotify(id);
        }
        else if(act === 'cocina') S.update(id, { status:'cocina', sentToKitchenBy: currentUser ? currentUser.name : '', sentToKitchenAt: new Date().toISOString() });
        else if(act === 'entregar'){
          if(!currentShift || !currentUser) return;
          openPayModal(id);
        }
        else if(act === 'cancelar') S.update(id, { status:'cancelado', cancelledBy: currentUser ? currentUser.name : '' });
        else if(act === 'reabrir') S.update(id, { status:'nuevo', reopenedBy: currentUser ? currentUser.name : '' });
        else if(act === 'comanda') openComandaOrNotify(id);
        else if(act === 'cuenta') openBillPreview(id);
        else if(act === 'factura') openInvoicePreview(invoiceSnapshot(S.get(id)));
        else if(act === 'imprimir') openPrintTicket(id);
      });
    }

    // --- Correos a clientes y suscriptores ---
    var emailsBtn = $('#emailsBtn');
    if(emailsBtn) emailsBtn.addEventListener('click', openEmailsModal);
    var emailsModal = $('#emailsModal');
    if(emailsModal) emailsModal.addEventListener('click', function(e){ if(e.target === emailsModal) closeModalEl(emailsModal); });
    var emailsX = $('#emailsCloseX'); if(emailsX) emailsX.addEventListener('click', function(){ closeModalEl('#emailsModal'); });
    var emailsClose = $('#emailsCloseBtn'); if(emailsClose) emailsClose.addEventListener('click', function(){ closeModalEl('#emailsModal'); });
    var emailsCopySubs = $('#emailsCopySubsBtn'); if(emailsCopySubs) emailsCopySubs.addEventListener('click', copySubscriberEmails);

    // --- Reportes por día / semana / mes / año ---
    var reportsBtn = $('#reportsBtn');
    if(reportsBtn) reportsBtn.addEventListener('click', openReportsModal);
    var reportsModal = $('#reportsModal');
    if(reportsModal){
      reportsModal.addEventListener('click', function(e){
        if(e.target === reportsModal){ closeModalEl(reportsModal); return; }
        var tab = e.target.closest('.report-tab');
        if(tab){
          reportState.mode = tab.dataset.reportMode || 'day';
          reportState.anchor = new Date();
          syncReportPickerToAnchor();
          renderReports();
          return;
        }
        var calNav = e.target.closest('[data-cal-nav]');
        if(calNav){
          var deltaM = parseInt(calNav.dataset.calNav, 10) || 0;
          var cal = reportState.calMonth || new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth(), 1);
          reportState.calMonth = new Date(cal.getFullYear(), cal.getMonth() + deltaM, 1);
          renderReports();
          return;
        }
        var calDay = e.target.closest('[data-cal-day]');
        if(calDay && !calDay.disabled){
          var parts = calDay.dataset.calDay.split('-');
          var picked = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
          reportState.anchor = picked;
          syncReportPickerToAnchor();
          renderReports();
          return;
        }
        var myBtn = e.target.closest('[data-month-year]');
        if(myBtn){
          var yDelta = parseInt(myBtn.dataset.monthYear, 10) || 0;
          var nowY = new Date().getFullYear();
          reportState.pickerYear = Math.min(nowY, (reportState.pickerYear || reportState.anchor.getFullYear()) + yDelta);
          renderReports();
          return;
        }
        var mPick = e.target.closest('[data-month-pick]');
        if(mPick && !mPick.disabled){
          var mi = parseInt(mPick.dataset.monthPick, 10) || 0;
          var py = reportState.pickerYear || reportState.anchor.getFullYear();
          reportState.anchor = new Date(py, mi, 1);
          reportState.calMonth = new Date(py, mi, 1);
          renderReports();
          return;
        }
        var cBtn = e.target.closest('button[data-report-closure]');
        if(cBtn){
          var c = findClosureByNumber(cBtn.dataset.reportClosure);
          if(c) openPrintDoc(closureDocHtml(c, false), 'Cierre de caja · #' + c.number, DOC_HINT);
          return;
        }
        var iBtn = e.target.closest('button[data-report-invoices]');
        if(iBtn){
          var ci = findClosureByNumber(iBtn.dataset.reportInvoices);
          if(ci) openInvoicesFromClosure(ci);
          return;
        }
      });
      reportsModal.addEventListener('change', function(e){
        if(e.target && e.target.id === 'reportYearSelect'){
          var y = parseInt(e.target.value, 10) || new Date().getFullYear();
          reportState.anchor = new Date(y, 0, 1);
          reportState.pickerYear = y;
          reportState.calMonth = new Date(y, 0, 1);
          renderReports();
        }
      });
    }
    var reportsX = $('#reportsCloseX'); if(reportsX) reportsX.addEventListener('click', function(){ closeModalEl('#reportsModal'); });
    var reportsClose = $('#reportsCloseBtn'); if(reportsClose) reportsClose.addEventListener('click', function(){ closeModalEl('#reportsModal'); });
    var reportPrev = $('#reportPrevBtn');
    if(reportPrev) reportPrev.addEventListener('click', function(){
      if(reportState.mode === 'all') return;
      if(reportState.mode === 'day') reportState.anchor = new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth(), reportState.anchor.getDate() - 1);
      else if(reportState.mode === 'week') reportState.anchor = new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth(), reportState.anchor.getDate() - 7);
      else if(reportState.mode === 'month') reportState.anchor = new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth() - 1, 1);
      else reportState.anchor = new Date(reportState.anchor.getFullYear() - 1, reportState.anchor.getMonth(), 1);
      syncReportPickerToAnchor();
      renderReports();
    });
    var reportNext = $('#reportNextBtn');
    if(reportNext) reportNext.addEventListener('click', function(){
      if(reportState.mode === 'all') return;
      if(reportState.mode === 'day') reportState.anchor = new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth(), reportState.anchor.getDate() + 1);
      else if(reportState.mode === 'week') reportState.anchor = new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth(), reportState.anchor.getDate() + 7);
      else if(reportState.mode === 'month') reportState.anchor = new Date(reportState.anchor.getFullYear(), reportState.anchor.getMonth() + 1, 1);
      else reportState.anchor = new Date(reportState.anchor.getFullYear() + 1, reportState.anchor.getMonth(), 1);
      syncReportPickerToAnchor();
      renderReports();
    });
    var reportsPrint = $('#reportsPrintBtn');
    if(reportsPrint) reportsPrint.addEventListener('click', function(){
      var data = getReportData();
      openPrintDoc(reportDocHtml(data), 'Reporte de ventas · ' + data.label, DOC_HINT + ' Reporte por período basado en cierres guardados.');
    });
    var reportsExBtn = $('#reportsExampleBtn');
    if(reportsExBtn) reportsExBtn.addEventListener('click', function(){
      if(!isAdmin()){ showAlert('Solo el administrador puede cargar ejemplos.'); return; }
      S.addExampleClosures(currentUser ? currentUser.name : '');
      reportState.anchor = new Date();
      syncReportPickerToAnchor();
      renderReports();
    });
    var reportsClrBtn = $('#reportsClearExampleBtn');
    if(reportsClrBtn) reportsClrBtn.addEventListener('click', function(){
      if(!isAdmin()){ showAlert('Solo el administrador puede quitar ejemplos.'); return; }
      S.removeExampleClosures(currentUser ? currentUser.name : '');
      reportState.anchor = new Date();
      syncReportPickerToAnchor();
      renderReports();
    });

    // Cierres guardados (ver / reimprimir)
    var closuresEl = $('#closuresList');
    if(closuresEl){
      closuresEl.addEventListener('click', function(e){
        var invBtn = e.target.closest('button[data-closure-invoices]');
        if(invBtn){
          var numI = Number(invBtn.dataset.closureInvoices);
          var ci = null;
          S.listClosures().forEach(function(x){ if(x.number === numI) ci = x; });
          if(ci) openInvoicesFromClosure(ci);
          return;
        }
        var btn = e.target.closest('button[data-closure]');
        if(!btn) return;
        var num = Number(btn.dataset.closure);
        var c = null;
        S.listClosures().forEach(function(x){ if(x.number === num) c = x; });
        if(!c) return;
        openPrintDoc(closureDocHtml(c, false), 'Cierre de caja · #' + c.number, DOC_HINT);
      });
    }

    // Modal de cierre
    var closeModal = $('#closeModal');
    if(closeModal) closeModal.addEventListener('click', function(e){ if(e.target === closeModal) closeModalEl(closeModal); });
    var closeX = $('#closeModalX'); if(closeX) closeX.addEventListener('click', function(){ closeModalEl('#closeModal'); });
    var countedInput = $('#closeCounted');
    if(countedInput) countedInput.addEventListener('input', function(){ formatMoneyInput(countedInput); var err = $('#closeError'); if(err) err.textContent = ''; updateCloseDiff(); });
    var closeInvoicesBtn = $('#closeInvoicesBtn'); if(closeInvoicesBtn) closeInvoicesBtn.addEventListener('click', openInvoicesFromCurrentShift);
    var closePrintBtn = $('#closePrintBtn'); if(closePrintBtn) closePrintBtn.addEventListener('click', handleClosePrint);
    var closeConfirmBtn = $('#closeConfirmBtn'); if(closeConfirmBtn) closeConfirmBtn.addEventListener('click', handleCloseConfirm);

    // Modal de inventario
    var invModal = $('#inventoryModal');
    if(invModal) invModal.addEventListener('click', function(e){ if(e.target === invModal) closeModalEl(invModal); });
    var invX = $('#invCloseX'); if(invX) invX.addEventListener('click', function(){ closeModalEl('#inventoryModal'); });
    var invClose = $('#invCloseBtn'); if(invClose) invClose.addEventListener('click', function(){ closeModalEl('#inventoryModal'); });
    var invPrint = $('#invPrintBtn'); if(invPrint) invPrint.addEventListener('click', handleInventoryPrint);

    // Modal de usuarios
    var usersModal = $('#usersModal');
    if(usersModal) usersModal.addEventListener('click', function(e){ if(e.target === usersModal) closeModalEl(usersModal); });
    var usersX = $('#usersCloseX'); if(usersX) usersX.addEventListener('click', function(){ closeModalEl('#usersModal'); });

    var myPassForm = $('#myPassForm');
    if(myPassForm){
      myPassForm.addEventListener('submit', async function(e){
        e.preventDefault();
        if(!currentUser) return;
        var cur = $('#myCurPass').value, n1 = $('#myNewPass').value, n2 = $('#myNewPass2').value;
        if(n1 !== n2){ showMsg('myPassMsg', 'La nueva clave y su repetición no coinciden.', true); return; }
        if(n1.length < 4){ showMsg('myPassMsg', 'La nueva clave debe tener al menos 4 caracteres.', true); return; }
        var who = currentUser.name;
        var res = await S.changeOwnPassword(currentUser.id, cur, n1);
        if(!res.ok){ showMsg('myPassMsg', res.error || 'No se pudo cambiar la clave.', true); return; }
        if(S.logAudit) S.logAudit('usuario', 'Cambio de clave propio', 'El usuario @' + currentUser.username + ' cambió su propia clave', who);
        myPassForm.reset();
        showMsg('myPassMsg', '✓ Tu clave se cambió. Úsala la próxima vez que inicies sesión.', false);
      });
    }

    var addUserForm = $('#addUserForm');
    if(addUserForm){
      addUserForm.addEventListener('submit', async function(e){
        e.preventDefault();
        if(!currentUser || currentUser.role !== 'admin') return;
        var res = await S.addUser({
          name: $('#newUserName').value,
          username: $('#newUserUser').value,
          role: $('#newUserRole').value,
          password: $('#newUserPass').value
        });
        if(!res.ok){ showMsg('addUserMsg', res.error || 'No se pudo agregar el usuario.', true); return; }
        if(S.logAudit) S.logAudit('usuario', 'Usuario agregado', '@' + res.user.username + ' · ' + res.user.name + ' · Rol: ' + (S.ROLE_LABELS[res.user.role] || res.user.role), currentUser ? currentUser.name : 'Administrador');
        addUserForm.reset();
        renderUsersList();
        showMsg('addUserMsg', '✓ Usuario @' + res.user.username + ' agregado. Ya puede iniciar sesión con la clave que le diste.', false);
      });
    }

    var usersListEl = $('#usersList');
    if(usersListEl){
      usersListEl.addEventListener('click', function(e){
        var btn = e.target.closest('button[data-uact]');
        if(!btn) return;
        var row = btn.closest('.user-row');
        if(!row) return;
        var uid = row.dataset.id;
        var user = S.listUsers().filter(function(u){ return u.id === uid; })[0];
        if(!user) return;
        if(btn.dataset.uact === 'reset-toggle'){
          var form = row.querySelector('.user-reset');
          if(form){
            form.hidden = !form.hidden;
            if(!form.hidden){ var inp = form.querySelector('input'); if(inp){ inp.value = ''; inp.focus(); } }
          }
          return;
        }
        if(btn.dataset.uact === 'toggle'){
          var res = S.setUserActive(uid, !user.active, currentUser.id);
          if(!res.ok){ showMsg('usersMsg', res.error || 'No se pudo cambiar el estado.', true); return; }
          if(S.logAudit) S.logAudit('usuario', user.active ? 'Usuario desactivado' : 'Usuario reactivado', user.name + ' (@' + user.username + ')', currentUser ? currentUser.name : 'Administrador');
          renderUsersList();
          showMsg('usersMsg', '✓ ' + user.name + ' quedó ' + (user.active ? 'desactivado' : 'activado') + '.', false);
        }
      });
      usersListEl.addEventListener('submit', async function(e){
        var form = e.target.closest('.user-reset');
        if(!form) return;
        e.preventDefault();
        var uid = form.dataset.uid;
        var inp = form.querySelector('input');
        var pass = inp ? inp.value : '';
        var res = await S.resetPassword(uid, pass);
        if(!res.ok){ showMsg('usersMsg', res.error || 'No se pudo cambiar la clave.', true); return; }
        var u = S.listUsers().filter(function(x){ return x.id === uid; })[0];
        if(S.logAudit) S.logAudit('usuario', 'Clave restablecida', 'Se restableció la clave de ' + (u ? u.name + ' (@' + u.username + ')' : 'un usuario'), currentUser ? currentUser.name : 'Administrador');
        form.reset(); form.hidden = true;
        showMsg('usersMsg', '✓ Clave actualizada para ' + (u ? u.name : 'el usuario') + '.', false);
      });
    }

    // Modal de impresión
    var printModal = $('#printModal');
    if(printModal) printModal.addEventListener('click', function(e){ if(e.target === printModal) closePrintModal(); });
    var printX = $('#printCloseX'); if(printX) printX.addEventListener('click', closePrintModal);
    var printNow = $('#printNow'); if(printNow) printNow.addEventListener('click', function(){ window.print(); });

    // --- Modal de cobro (pago único / mixto / dividir cuenta / descuento) ---
    var payModal = $('#payModal');
    if(payModal){
      payModal.addEventListener('click', function(e){
        if(e.target === payModal){ closePayModal(); return; }
        if(e.target.closest('#payCloseX')){ closePayModal(); return; }
        var tab = e.target.closest('.pay-tab');
        if(tab){
          if(!payState) return;
          var mode = tab.dataset.paymode === 'split' ? 'split' : 'single';
          if(payState.mode !== mode){
            payState.mode = mode;
            setPayError('');
            if(mode === 'split'){ ensureSplitParts(false); setSplitMsg('', false); }
            renderPayAll();
          }
          return;
        }
        var stepBtn = e.target.closest('[data-split-step]');
        if(stepBtn){
          if(!payState || splitPaidCount() > 0) return;
          var step = parseInt(stepBtn.dataset.splitStep, 10) || 0;
          if(step > 0){ addSplitPart(); setSplitMsg('Persona agregada. Asígnale productos o escribe cuánto paga; el resto se ajusta automáticamente.', false); }
          else if(removeLastSplitPart()){ setSplitMsg('', false); }
          renderSplitPane();
          return;
        }
        if(e.target.closest('#splitAddBtn')){
          if(!payState || splitPaidCount() > 0) return;
          if(addSplitPart()){
            setSplitMsg('Persona agregada. Asígnale productos o escribe cuánto paga; el resto se ajusta automáticamente.', false);
            renderSplitPane();
          }
          return;
        }
        if(e.target.closest('#splitEqualBtn')){
          if(!payState || splitPaidCount() > 0) return;
          applyEqualSplit();
          setSplitMsg('Partes iguales aplicadas.', false);
          renderSplitPane();
          return;
        }
        if(e.target.closest('#splitResetBtn')){
          if(!payState || splitPaidCount() > 0) return;
          payState.splitCount = payState.parts.length || payState.splitCount || 2;
          payState.parts = [];
          ensureSplitParts(true);
          setSplitMsg('División reiniciada en partes iguales.', false);
          renderSplitPane();
          return;
        }
        var assignBtn = e.target.closest('button[data-assign-line]');
        if(assignBtn){
          if(!payState || splitPaidCount() > 0 || assignBtn.disabled) return;
          assignSplitLine(parseInt(assignBtn.dataset.assignLine, 10), assignBtn.dataset.assignPart);
          return;
        }
        var partBtn = e.target.closest('button[data-part-pay]');
        if(partBtn){ payPart(partBtn.dataset.partPay); return; }
        if(e.target.closest('#splitDeliverBtn')){ handleSplitDeliver(); return; }
        if(e.target.closest('#paySingleBtn')){ paySingleAction(); return; }
        if(e.target.closest('#payDiscountRemove')){ removeDiscount(); return; }
      });
      payModal.addEventListener('change', function(e){
        if(!payState) return;
        if(e.target.name === 'payOneMethod'){
          payState.singleMethod = e.target.value;
          var mbox = $('#payMixedBox');
          if(mbox) mbox.hidden = payState.singleMethod !== 'Mixto';
          setPayError('');
          if(payState.singleMethod === 'Mixto'){
            var o = getPayOrder();
            var bal = o ? S.orderBalance(o) : 0;
            if(!payState.mixCash && !payState.mixTransfer) resetMixAmounts(bal);
            updateMixInputs();
          }
          return;
        }
        if(e.target.id === 'splitRestSelect'){
          if(splitPaidCount() > 0) return;
          setSplitRest(e.target.value);
          renderSplitPane();
          setSplitMsg('', false);
          return;
        }
        var methodSel = e.target.closest('[data-part-method]');
        if(methodSel){
          var row = methodSel.closest('.split-row'); if(!row) return;
          var idx = parseInt(row.dataset.idx, 10);
          if(payState.parts[idx]) payState.parts[idx].method = methodSel.value === 'Transferencia' ? 'Transferencia' : 'Efectivo';
          return;
        }
        if(e.target.id === 'payDiscountType'){
          var val = $('#payDiscountValue');
          if(val){
            var d = onlyDigits(val.value);
            val.value = e.target.value === 'amount' && d ? formatInputAmount(parseInt(d, 10)) : d;
          }
          showMsg('payDiscountMsg', '', false);
        }
      });
      payModal.addEventListener('input', function(e){
        if(!payState) return;
        if(e.target.id === 'payDiscountValue'){
          var typeEl = $('#payDiscountType');
          if(typeEl && typeEl.value === 'amount'){ formatMoneyInput(e.target); }
          else { e.target.value = onlyDigits(e.target.value).slice(0, 3); }
          return;
        }
        if(e.target.id === 'payMixCash' || e.target.id === 'payMixTransfer'){
          var o = getPayOrder(); var balance = o ? S.orderBalance(o) : 0;
          var val = Math.min(balance, Math.max(0, parseMoney(e.target.value)));
          if(e.target.id === 'payMixCash'){ payState.mixCash = val; payState.mixTransfer = balance - val; }
          else { payState.mixTransfer = val; payState.mixCash = balance - val; }
          updateMixInputs();
          setPayError('');
          return;
        }
        var nameInp = e.target.closest('[data-part-name]');
        if(nameInp){
          var r1 = nameInp.closest('.split-row'); var idx1 = parseInt(r1.dataset.idx, 10);
          var p1 = payState.parts[idx1];
          if(p1){ p1.name = nameInp.value; syncSplitNameLabels(p1); }
          return;
        }
        var amtInp = e.target.closest('[data-part-amount]');
        if(amtInp){
          formatMoneyInput(amtInp);
          var r2 = amtInp.closest('.split-row'); var idx2 = parseInt(r2.dataset.idx, 10);
          var p2 = payState.parts[idx2];
          if(!p2) return;
          var typed = parseMoney(amtInp.value);
          if(payState.restPartId === p2.id){
            // Si escriben directamente en quien recibe el resto, otra persona pasa a recibirlo.
            var newRest = chooseOtherRest(idx2);
            if(newRest){
              payState.restPartId = newRest.id;
              newRest.manual = null;
              p2.manual = typed;
              recomputeSplitAmounts();
              renderSplitPane();
              var again = document.querySelector('#splitList .split-row[data-idx="' + idx2 + '"] [data-part-amount]');
              if(again){
                again.focus();
                try{ again.setSelectionRange(again.value.length, again.value.length); }catch(err){}
              }
              setSplitMsg('', false);
              return;
            }
          }
          p2.manual = typed;
          recomputeSplitAmounts();
          updateSplitAmountsDom();
          updateSplitSummary();
          setSplitMsg('', false);
          return;
        }
      });
      var discountForm = $('#payDiscountForm');
      if(discountForm) discountForm.addEventListener('submit', handleDiscountSubmit);
    }

    // --- Lista de facturas (del turno o de un cierre) ---
    var invModal = $('#invoicesModal');
    if(invModal) invModal.addEventListener('click', function(e){ if(e.target === invModal) closeInvoicesModal(); });
    var invListX = $('#invListCloseX'); if(invListX) invListX.addEventListener('click', closeInvoicesModal);
    var invListClose = $('#invListCloseBtn'); if(invListClose) invListClose.addEventListener('click', closeInvoicesModal);
    var invListEl = $('#invoiceList');
    if(invListEl){
      invListEl.addEventListener('click', function(e){
        var btn = e.target.closest('button[data-invoice-view]');
        if(!btn) return;
        var i = parseInt(btn.dataset.invoiceView, 10);
        if(invoicesCtx[i]) openInvoicePreview(invoicesCtx[i]);
      });
    }

    // --- Último cierre en la pantalla de abrir caja (reimprimir / ver facturas) ---
    var gateReprint = $('#openGateReprintBtn');
    if(gateReprint){
      gateReprint.addEventListener('click', function(){
        var cs = S.listClosures();
        if(!cs.length) return;
        openPrintDoc(closureDocHtml(cs[0], false), 'Cierre de caja · #' + cs[0].number, DOC_HINT);
      });
    }
    var gateInvoices = $('#openGateInvoicesBtn');
    if(gateInvoices){
      gateInvoices.addEventListener('click', function(){
        var cs = S.listClosures();
        if(!cs.length) return;
        openInvoicesFromClosure(cs[0]);
      });
    }

    // Escape
    document.addEventListener('keydown', function(e){
      if(e.key !== 'Escape') return;
      var printEl = $('#printModal');
      if(printEl && printEl.classList.contains('show')){ closePrintModal(); return; }
      ['#auditModal','#settingsModal','#productsModal','#emailsModal','#reportsModal','#invoicesModal','#payModal','#purchasesModal','#usersModal','#inventoryModal','#closeModal'].forEach(function(id){
        var el = $(id);
        if(el && el.classList.contains('show')) closeModalEl(el);
      });
    });

    // Reiniciar demo (doble toque)
    var resetBtn = $('#resetBtn');
    if(resetBtn){
      resetBtn.addEventListener('click', function(){
        if(!isAdmin()){ showAlert('🔒 Solo el administrador puede reiniciar la demo.'); return; }
        if(!resetArmed){
          resetArmed = true;
          resetBtn.textContent = '¿Seguro? Toca otra vez para borrar todo';
          clearTimeout(resetTimer);
          resetTimer = setTimeout(function(){ resetArmed = false; resetBtn.textContent = 'Reiniciar demo (borra pedidos, usuarios y cierres)'; }, 3500);
          return;
        }
        resetArmed = false; clearTimeout(resetTimer);
        resetBtn.textContent = 'Reiniciar demo (borra pedidos, usuarios y cierres)';
        closeAllModalsExceptPrint(); closePrintModal();
        currentShift = null;
        S.resetAll(currentUser ? currentUser.name : '');
        logout('Demo reiniciada. Entra otra vez con admin / RetroBull2026 o cajero1 / Caja2026.');
      });
    }
  }

  // ===== Suscripciones =====
  function onOrders(list){
    latestOrders = list;
    var newOnes = list.filter(function(o){ return o.status === 'nuevo' && !knownIds.has(o.id); });
    knownIds = new Set(list.map(function(o){ return o.id; }));
    if(isAppVisible()){
      renderAll(list);
      if(!firstLoad && newOnes.length){
        S.beep(2);
        var o = newOnes[0];
        showAlert('🔔 Nuevo pedido ' + S.shortId(o.id) + ' · ' + S.modeLabel(o) + ' · ' + money(o.total));
      }
    }
    firstLoad = false;
    checkNewEmails();
  }

  function onState(){
    if(!currentUser) return;
    var all = S.listUsers();
    var fresh = null;
    for(var i = 0; i < all.length; i++){ if(all[i].id === currentUser.id && all[i].active){ fresh = all[i]; break; } }
    if(!fresh){ logout('Tu usuario fue desactivado. Pide a un administrador que te active o usa otro usuario.'); return; }
    currentUser = fresh;
    applyBusinessSettings();
    var shell = $('#appShell'), openGate = $('#openGate');
    if(shell && !shell.hidden){
      var sh = S.getShift();
      if(!sh){
        currentShift = null;
        showOpenGate('La caja fue cerrada.');
        return;
      }
      var changedShift = !currentShift || currentShift.id !== sh.id;
      currentShift = sh;
      if($('#usersModal') && $('#usersModal').classList.contains('show')){
        fillMe();
        if(currentUser.role === 'admin') renderUsersList();
      }
      if($('#productsModal') && $('#productsModal').classList.contains('show')){
        if(currentUser.role !== 'admin') closeProductsModal();
        else if($('#productsListView') && !$('#productsListView').hidden) renderProductsList();
      }
      if($('#settingsModal') && $('#settingsModal').classList.contains('show') && currentUser.role !== 'admin') closeSettingsModal();
      if($('#auditModal') && $('#auditModal').classList.contains('show') && currentUser.role !== 'admin') closeAuditModal();
      renderAll(latestOrders);
    } else {
      if(openGate && !openGate.hidden){
        var sh2 = S.getShift();
        if(sh2){ currentShift = sh2; enterApp(); return; }
        if(currentUser) setText('openUserName', currentUser.name);
      }
    }
    checkNewEmails();
  }

  // ===== Reloj =====
  function updateClock(){
    var el = $('#clock');
    if(!el) return;
    try{
      el.textContent = new Date().toLocaleTimeString('es-CO', { hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:true }).replace(/\s+/g, ' ');
    }catch(err){}
  }

  async function init(){
    updateClock();
    setInterval(updateClock, 1000);
    setInterval(renderFromLatest, 30000);
    bindEvents();
    applyBusinessSettings();
    await S.ensureReady();
    S.subscribe(onOrders);
    S.subscribeState(onState);

    var saved = '';
    try{ saved = sessionStorage.getItem(AUTH_KEY) || ''; }catch(err){}
    if(saved){
      var users = S.listUsers();
      var u = null;
      for(var i = 0; i < users.length; i++){ if(users[i].username === saved && users[i].active){ u = users[i]; break; } }
      if(u){
        currentUser = u;
        if(S.getShift()){ currentShift = S.getShift(); enterApp(); }
        else { showOpenGate(''); }
        return;
      }
      try{ sessionStorage.removeItem(AUTH_KEY); }catch(err){}
    }
    showLogin();
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
