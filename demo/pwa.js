/* Carta Viva · PWA para Caja y Cocina (DEMO)
   - Registra el service worker (sw.js) para que la app sea instalable.
   - Muestra botones "Instalar app" y captura el aviso nativo del navegador.
   - Si el navegador no da instalación automática, explica cómo instalarla
     en Chrome/Edge, Safari de Mac, iPhone/iPad o Android.
   Solo se carga en cajero.html y cocina.html. Cliente NO es instalable. */
(function(){
  'use strict';

  var deferredPrompt = null;
  var standalone = false;
  try{
    standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }catch(err){}

  function isAppleMobile(){
    return /iphone|ipad|ipod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isAndroid(){
    return /android/i.test(navigator.userAgent || '');
  }
  function isMac(){
    return /macintosh|mac os x/i.test(navigator.userAgent || '') && !isAppleMobile();
  }
  function isSafari(){
    var ua = navigator.userAgent || '';
    return /safari/i.test(ua) && !/chrome|chromium|crios|edg|opr|firefox/i.test(ua);
  }

  function helpHtml(){
    var appName = document.documentElement.getAttribute('data-pwa-app') || 'esta app';
    var h = '<div class="pwa-help-card" role="document">' +
      '<h3>Instalar ' + appName + '</h3>' +
      '<p>Al instalarla queda como una app en tu equipo o celular: ícono propio y pantalla completa, sin la barra del navegador.</p>';
    if(isAppleMobile()){
      h += '<ol>' +
        '<li>Abre esta página en <b>Safari</b>.</li>' +
        '<li>Toca el botón <b>Compartir</b> (cuadrado con flecha hacia arriba).</li>' +
        '<li>Elige <b>Agregar a pantalla de inicio</b> y pulsa <b>Agregar</b>.</li>' +
      '</ol>';
    } else if(isAndroid()){
      h += '<ol>' +
        '<li>Abre esta página en <b>Chrome</b>.</li>' +
        '<li>Toca el menú <b>⋮</b> (arriba a la derecha).</li>' +
        '<li>Elige <b>Instalar app</b> o <b>Agregar a la pantalla principal</b> y confirma.</li>' +
      '</ol>';
    } else if(isSafari() && isMac()){
      h += '<ol>' +
        '<li>En Safari de Mac, abre el menú <b>Archivo</b>.</li>' +
        '<li>Elige <b>Agregar al Dock…</b> (también puede aparecer el botón <b>Compartir → Agregar al Dock</b>).</li>' +
        '<li>Confirma el nombre y pulsa <b>Agregar</b>. Queda en el Dock y en Launchpad.</li>' +
      '</ol>';
    } else {
      h += '<ol>' +
        '<li>Abre esta página en <b>Chrome</b> o <b>Edge</b>.</li>' +
        '<li>Pulsa el ícono de <b>instalar</b> en la barra de direcciones o el menú <b>⋮</b> / <b>…</b>.</li>' +
        '<li>Elige <b>Instalar ' + appName + '…</b> (o “Instalar app”) y confirma. En Mac queda en Launchpad/Spotlight; en Windows en el menú Inicio.</li>' +
      '</ol>';
    }
    h += '<p class="pwa-help-note"><b>Ojo:</b> esta demo guarda los datos en este navegador. La app instalada comparte la información con las demás pestañas del mismo navegador/equipo; entre equipos distintos hace falta servidor.</p>' +
      '<div class="pwa-help-actions"><button type="button" class="btn btn-gold btn-sm" data-pwa-close>Entendido</button></div>' +
    '</div>';
    return h;
  }

  function closeHelp(){
    var m = document.getElementById('pwaHelpModal');
    if(!m) return;
    m.hidden = true;
    m.setAttribute('aria-hidden', 'true');
  }

  function openHelp(){
    if(standalone) return;
    var m = document.getElementById('pwaHelpModal');
    if(!m){
      m = document.createElement('div');
      m.id = 'pwaHelpModal';
      m.className = 'pwa-help';
      m.setAttribute('role', 'dialog');
      m.setAttribute('aria-modal', 'true');
      m.setAttribute('aria-label', 'Cómo instalar la app');
      document.body.appendChild(m);
      m.addEventListener('click', function(e){
        if(e.target === m || e.target.closest('[data-pwa-close]')) closeHelp();
      });
      document.addEventListener('keydown', function(e){
        if(e.key === 'Escape' && !m.hidden) closeHelp();
      });
    }
    m.innerHTML = helpHtml();
    m.hidden = false;
    m.setAttribute('aria-hidden', 'false');
    var closeBtn = m.querySelector('[data-pwa-close]');
    if(closeBtn) closeBtn.focus();
  }

  function syncButtons(){
    var buttons = document.querySelectorAll('[data-install-app]');
    Array.prototype.forEach.call(buttons, function(btn){
      if(standalone){
        btn.hidden = true;
        btn.disabled = true;
      } else {
        btn.hidden = false;
        btn.disabled = false;
      }
    });
  }

  async function handleInstallClick(e){
    if(e) e.preventDefault();
    if(standalone) return;
    if(deferredPrompt){
      var evt = deferredPrompt;
      deferredPrompt = null;
      try{
        evt.prompt();
        var choice = await evt.userChoice;
        if(choice && choice.outcome === 'accepted'){
          // El navegador abre la ventana de la app instalada.
          standalone = true;
          syncButtons();
        }
      }catch(err){
        openHelp();
      }
      return;
    }
    openHelp();
  }

  window.addEventListener('beforeinstallprompt', function(e){
    e.preventDefault();
    deferredPrompt = e;
    document.documentElement.classList.add('pwa-installable');
    syncButtons();
  });

  window.addEventListener('appinstalled', function(){
    deferredPrompt = null;
    standalone = true;
    syncButtons();
  });

  function init(){
    syncButtons();
    var buttons = document.querySelectorAll('[data-install-app]');
    Array.prototype.forEach.call(buttons, function(btn){
      btn.addEventListener('click', handleInstallClick);
    });
    // Registrar el service worker (en HTTPS o localhost/127.0.0.1)
    if('serviceWorker' in navigator){
      window.addEventListener('load', function(){
        navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function(err){
          console.warn('Carta Viva PWA: no se pudo registrar el service worker.', err);
        });
      });
    }
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
