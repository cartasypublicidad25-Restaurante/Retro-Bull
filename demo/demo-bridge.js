/* Puente entre la carta del cliente (copia demo) y el panel de Caja/Cocina.
   En la versión real esto lo haría el backend; aquí solo guarda en localStorage del navegador. */
(function(){
  'use strict';

  window.RBDemo = {
    pushOrder: function(data){
      if(!window.RBDemoStore) return '';
      var order = window.RBDemoStore.add(Object.assign({ source:'cliente' }, data));
      return order.id;
    }
  };

  function prefillFromQuery(){
    try{
      var params = new URLSearchParams(window.location.search);
      var mesa = (params.get('mesa') || '').replace(/[^0-9a-zA-Z]/g, '').slice(0, 6);
      if(!mesa) return;
      var radio = document.querySelector('input[name="mode"][value="Mesa"]');
      if(radio){
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles:true }));
      }
      var input = document.querySelector('#mesa');
      if(input) input.value = mesa;
      var badge = document.createElement('div');
      badge.className = 'demo-qr-badge';
      badge.innerHTML = 'QR demo · <b>Mesa ' + mesa + '</b>';
      var ribbon = document.querySelector('.demo-ribbon');
      if(ribbon) ribbon.appendChild(badge); else document.body.appendChild(badge);
    }catch(err){}
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prefillFromQuery);
  else prefillFromQuery();
})();
