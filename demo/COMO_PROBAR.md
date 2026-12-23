# Carta Viva Retro Bull — DEMO LOCAL (Cliente + Caja + Cocina)

Demo funcional hecha el 22 dic 2026 para mostrar cómo se vería y operaría el sistema completo **antes** de conectar un servidor real. No se subió a GitHub.

## Abrir la demo
Con el servidor local encendido en el puerto 8766:

- Inicio / instrucciones: **http://127.0.0.1:8766/index.html**
- Caja (cajero): **http://127.0.0.1:8766/cajero.html**
- Cocina: **http://127.0.0.1:8766/cocina.html**
- Carta del cliente (con QR de ejemplo Mesa 4): **http://127.0.0.1:8766/cliente.html?mesa=4**
- Carta del cliente sin mesa: **http://127.0.0.1:8766/cliente.html**

Si el servidor no está encendido:

```bash
cd "/Users/vanegasdj/Documents/PROGRAMA VANEGAS DJ/CARTAS/PAGINAS_WEB/RETROBULL_DEMO_CARTA_VIVA"
python3 -m http.server 8766 --bind 127.0.0.1
```

Abre todas las pestañas en el **mismo navegador** (no incógnito) para que se compartan los pedidos.

## Usuarios de ejemplo (DEMO)
| Usuario | Clave | Rol |
|---|---|---|
| `admin` | `RetroBull2026` | Administrador: todo + aplicar/quitar descuentos, anular/reabrir pedidos, agregar personal y cambiar claves, cargar/quitar ejemplos de reportes |
| `cajero1` | `Caja2026` | Mesero/cajero: abrir/operar caja, vender, cobrar (efectivo, transferencia, mixto y dividir cuenta), compras, cerrar caja, reportes (solo lectura), cambiar su propia clave. **No aplica descuentos ni anula/reabre facturas.** |

- Al entrar a Caja **siempre** se pide usuario y clave (sesión por pestaña; pestaña nueva vuelve a pedir login).
- Claves con hash SHA-256 + sal en `localStorage` (`rb_demo_users_v2`). Solo demo; en producción va con backend.
- “Usuarios y claves”: el admin agrega personal, restablece claves y activa/desactiva; cada usuario cambia su propia clave. No deja desactivar el usuario en uso ni el último administrador activo.

## Turno de caja
1. **Iniciar sesión** con usuario y contraseña.
2. **Abrir caja** con la **base inicial en efectivo** (botones rápidos $50.000, $100.000, $200.000, $0).
3. **Operar pedidos:** llegan de la carta (o con **＋ Simular pedido**), se aceptan, se envían a cocina, se cobran y se entregan.
4. **Fórmula del efectivo en caja:**
   **Efectivo en caja = base inicial + pagos en efectivo recibidos − compras pagadas en efectivo.**
   - Los pagos por **transferencia** suman a las ventas, pero no al efectivo físico.
   - Las **compras por transferencia** quedan registradas, pero no descuentan efectivo.
   - El efectivo en caja se muestra en la barra superior y en “Resumen del turno”; se actualiza al registrar cada pago/compra.
5. **Cerrar caja:** pide contar el efectivo, calcula la diferencia (Cuadra / Faltan / Sobran), guarda el cierre (con facturas, productos y compras) y vuelve a “Abrir caja”. Si hay pedidos activos, no deja cerrar hasta entregarlos o cancelarlos.

## Documentos que se imprimen
Todos abren el **diálogo de impresión del navegador**: ahí se elige **cualquier impresora instalada en el sistema operativo** (térmica, USB, red, Bluetooth) o “Guardar como PDF”. La app no instala drivers; no imprime automáticamente (siempre se pulsa Imprimir).

| Documento | Cuándo | Qué lleva |
|---|---|---|
| **Comanda de cocina** | Al pulsar **Aceptar pedido** se abre automáticamente; también botón 🖨 Comanda | Solo **alimentos**, sin bebidas, sin precios; #pedido, mesa/modo, cantidades, “Para:” y observaciones. 80 mm. |
| **Cuenta de mesa** | Botón **🧾 Cuenta** en el pedido (cuando la mesa pida la cuenta) | **Todos los productos incluidos bebidas**, precio unitario, subtotal, descuento si existe, total a pagar y estado (por pagar / pagado). No es comprobante de pago. 80 mm. |
| **Recibo / ticket** | Botón **Imprimir** en el pedido; en entregados **Reimprimir recibo** | Productos, descuento (motivo y monto), total a pagar, **cuánto en efectivo y cuánto en transferencia**, detalle por persona/pago y “Pagado”. 80 mm. |
| **Factura / recibo** | Botón **Ver factura** en entregado, o desde **Facturas del turno** / **Facturas del cierre** | Documento en hoja normal: productos con precio unitario, descuentos, total, efectivo vs transferencia, detalle de pagos, quién atendió/entregó. |
| **Inventario del turno** | **📦 Inventario → Imprimir inventario** | Unidades vendidas por producto y categoría, resumen por familias (Hamburguesas, Papas, Bebidas, Otros), total productos, descuentos y neto. |
| **Cierre de caja** | **Imprimir cierre** antes de confirmar, o después desde “Último cierre” / “Cierres de caja” | Resumen de caja (base, efectivo, transferencia, descuentos, total, compras, esperado, contado, diferencia), pedidos entregados con efectivo/transferencia, productos vendidos por familia y unidad, **detalle de compras** y firmas. |

## Cobro: descuentos, pago mixto y dividir cuenta
En pedidos **Listos**, el botón **💳 Cobrar y entregar** abre el modal de cobro:

- **Descuento (solo administrador):** por porcentaje (%) o monto ($), con motivo opcional (ej. “cortesía”). Se descuenta del subtotal y queda registrado quién lo aplicó. Se puede quitar mientras no haya pagos parciales de una cuenta dividida. Si entra un **mesero/cajero**, el formulario de descuento no aparece: ve el aviso “Solo el administrador puede aplicar o quitar descuentos” y puede cobrar con el descuento que ya esté aplicado. **Anular (Rechazar/Cancelar) y Reabrir pedidos también es solo del administrador.**
- **Paga todo uno:** Efectivo, Transferencia o **Mixto**. En Mixto se escribe cuánto va en efectivo (o en transferencia) y el otro monto se completa solo; ambos deben ser mayores a 0 y sumar el total a pagar. Se registra un pago por método y el pedido queda entregado.
- **Dividir cuenta:**
  - Cantidad de personas de 2 a 12 (si el pedido trae “Para: Ana / Luis” usa esos nombres; si no, Persona 1, 2…). Nombres y montos editables. El botón **＋ Agregar otro** (o el `+`) suma una persona nueva sin borrar lo que ya tenían las demás; el botón `−` quita la última.
  - **¿Qué paga cada persona?:** lista de los productos del pedido (cantidad, nombre, “Para:” si viene de grupo y valor). Se toca un producto y luego el nombre de la persona que lo paga; el chip queda marcado ✓ y el monto de esa persona se calcula con sus productos. Un producto solo puede estar asignado a una persona (si se reasigna, se mueve). Si hay descuento aplicado, los valores de los productos ya vienen con el descuento prorrateado para que sumen exactamente el total a pagar.
  - **El resto lo paga [selector]:** por defecto es la última persona (al agregar otra, la nueva pasa a recibir el resto). Si alguien paga menos de lo que le corresponde (ejemplo: Ana solo tiene **$15.000**), se escribe ese monto y **a quien recibe el resto se le suma automáticamente la diferencia** (Luis recibe el resto). La suma asignada siempre se mantiene igual al total a pagar; cada fila muestra sus productos y el ajuste si lo hay. También se puede cambiar quién recibe el resto en el selector.
  - Si se escribe directamente en el monto de quien recibe el resto, esa persona pasa a pagar un monto fijo y otra persona toma el rol de recibir el resto.
  - Botones **Partes iguales** (reparte por igual y limpia asignaciones de productos) y **Reiniciar división** (solo antes de registrar el primer pago).
  - Cada persona tiene su método (Efectivo o Transferencia) y su botón **Cobrar $X**. Si alguna persona queda en $0 o los montos no cuadran (solo posible si se asignan productos por encima del total), avisa y bloquea el cobro. Al cobrar una parte queda **✓ Pagado**, se registra el pago y las partes y asignaciones se fijan.
  - El efectivo en caja sube en el momento en que se recibe cada parte en efectivo, aunque el pedido siga Listo. Cuando están todas pagadas aparece **Entregar pedido ✓**.
  - Si se cierra el modal con pagos parciales, al reabrirlo se retoma la división guardada.
- **Importante:** los descuentos y las cuentas divididas no se pueden modificar cuando ya hay pagos parciales de una división; primero hay que terminar de cobrar.

## Compras del turno
- Botón **🛒 Compras**:
  - Campos: **¿Qué se compró?**, **Costo**, **¿Con qué se pagó?** (Efectivo o Transferencia), **Nota / proveedor** opcional.
  - Lista de compras del turno con hora, quién la registró, método, costo y botón **Quitar** (para corregir errores).
  - Totales: Total compras, Efectivo y Transferencia.
  - Las compras en **efectivo** descuentan del efectivo en caja; las de **transferencia** solo se reportan.
- En el **cierre de caja**: aparece el total de compras, compras en efectivo, compras por transferencia y una sección **“Compras del turno (detalle)”** con cada compra, hora, descripción/nota, pago y costo.
- Alcance: es un registro manual de compras/gastos del turno; no es facturación electrónica de proveedores ni control de inventario de bodega.

## Facturas y reimpresión del cierre
- **Antes de cerrar:** en el modal **Cerrar caja** → botón **🧾 Facturas del turno** lista todas las facturas de pedidos entregados en el turno (#pedido, modo, hora, efectivo, transferencia, total, descuento). Cada una tiene **Ver factura**; al cerrarla se vuelve a la lista.
- **Después de cerrar:** la pantalla “Abrir caja” muestra el **Último cierre guardado** con:
  - **🖨 Reimprimir cierre**: vuelve a mostrar el documento completo (incluye compras y productos).
  - **🧾 Ver facturas**: abre la lista de todas las facturas guardadas en ese cierre.
- En “Cierres de caja” (panel lateral de Caja) cada cierre guarda botones **🖨 Cierre** y **🧾 Facturas** para reimprimir o revisar cualquier cierre anterior.
- El cierre guarda una copia completa de las facturas (`invoices`), productos (`products`) y compras (`purchases`), por lo que se pueden revisar aunque los pedidos del turno ya se hayan archivado/limpiado.

## Inventario
- Botón **📦 Inventario**: todos los productos agrupados por categoría con precio, unidades vendidas y total; resumen por familias (**Hamburguesas**, **Papas**, **Bebidas**, **Otros**), total productos, descuentos aplicados y **total neto vendido**.
- Es el inventario de **salida del turno** (unidades vendidas). No controla stock físico, entradas, mermas ni mínimos; eso sería otro módulo.

## Roles y permisos (demo)
- **Administrador:** todo. Único que puede **aplicar/quitar descuentos** y **anular/reabrir pedidos o facturas**. También administra usuarios/claves y los ejemplos de reportes.
- **Mesero / cajero:** toma pedidos, acepta (imprime comanda), envía a cocina, imprime cuenta/recibo/factura, cobra (efectivo, transferencia, mixto), divide cuentas, registra compras, consulta inventario y reportes, cierra caja y cambia su propia clave. No ve botones de descuento, cancelar ni reabrir; los intentos por código también se bloquean en la interfaz.
- En producción estos permisos se validan en el servidor, no solo en la pantalla.

## Reportes por día / semana / mes / año
- Botón **📈 Reportes** en Caja (abre el historial de cierres guardados).
- Pestañas **Semana** (lunes a domingo), **Mes**, **Año** y **Todo**; flechas ← → para moverse entre períodos (no deja avanzar al futuro).
- Tarjetas: Ventas del período (netas), Efectivo, Transferencia, Descuentos, Compras, Cierres de caja y Promedio por cierre; incluye ticket promedio, ventas − compras y diferencia acumulada.
- Lista de **cierres del período** con botones **Cierre** (reimprimir) y **Facturas** (ver las facturas guardadas); resumen por familias (Hamburguesas, Papas, Bebidas, Otros) y **productos más vendidos**.
- **🖨 Imprimir reporte:** genera un documento con el resumen, familias, top productos y la tabla de cierres del período.
- Solo se alimenta de **cierres guardados** (turnos cerrados). El turno abierto actual no se incluye hasta cerrarlo. El admin puede pulsar **Cargar ejemplo (demo)** para ver el reporte con 8 cierres de ejemplo repartidos en la semana, meses y año; **Quitar ejemplos** los elimina. Los ejemplos van marcados “ejemplo” y “Reiniciar demo” también los borra.
- **Cada turno inicia en $0** (la caja no arrastra efectivo del turno anterior): al abrir se ingresa la base y al cerrar se guarda el histórico para estos reportes.

## Videos explicativos (demo)
En `../RETROBULL_VIDEOS_EXPLICATIVOS/` hay 4 videos verticales 1080×1920 (MP4, con voz en off en español) que muestran paso a paso la demo móvil:
- `01_cliente_como_pedir.mp4` — para clientes: escanear QR, filtros, carrito, “¿Piden en grupo?”, correo y aviso de pedido listo/enviado.
- `02_mesero_tomar_pedidos_y_cobrar.mp4` — para meseros/cajeros: login, abrir caja, aceptar pedido, comanda, cuenta, cobro mixto, dividir cuenta y permisos.
- `03_administrador_caja_y_reportes.mp4` — para el administrador: caja, descuentos y facturas, compras, correos y suscriptores, cierre y reportes con calendario.
- `04_cocina_comandas_y_listo.mp4` — para cocina: comandas solo con alimentos, notas resaltadas, marcar listo y volver a cocina.
Los guiones completos y las portadas (`PORTADAS/`) están en `GUIONES.md`. Son piezas demo con sello DEMO, voz sintética local y sin música; para uso real hay que actualizar el QR/enlace y quitar el sello.

## Cocina: historial de platos que salieron (fecha y hora)
- En **Cocina**, debajo de las columnas “En cocina” y “Listos”, está la sección **📤 Salieron de cocina** (historial de hoy):
  - Muestra los pedidos que ya se marcaron **Listo** o que ya fueron **Entregados** en el día, ordenados del más reciente al más antiguo.
  - Cada tarjeta lleva: número de pedido, modo (Mesa 4, Para llevar, Domicilio), estado (**Listo** o **Entregado**), **fecha y hora en que quedó listo** (`kitchenReadyAt`), y si ya se entregó, **fecha y hora de entrega** (`deliveredAt`).
  - Lista solo los **alimentos** con cantidad, nombre, “Para:” y observaciones (sin bebidas ni precios), más la nota de bebidas no incluidas.
  - Sirve para responder si el cajero o un cliente pregunta por un pedido que ya salió, aunque ya se haya entregado.
- Las tarjetas de **En cocina** y **Listos** muestran **fecha y hora completas**; al marcar Listo se guarda `kitchenReadyAt` y `kitchenReadyBy: "Cocina"` y se muestra “Listo: fecha y hora”. “Volver a cocina” limpia esos campos y devuelve el pedido a pendientes.
- La **comanda impresa** y la tarjeta de pedido en Caja muestran **fecha y hora completas**; los recibos, cuentas, facturas, cierres y reportes ya incluyen sus fechas y horas.

## Historial de cambios / bitácora (solo administrador, no se borra)
- En Caja, el administrador tiene el botón **📜 Historial** (el cajero/mesero no lo ve ni puede abrirlo por código). Abre la bitácora de **solo lectura** de todo lo importante con **fecha y hora**, acción, detalle y usuario:
  - Productos: agregado, modificado (precio anterior → nuevo, imagen, ingredientes, categoría, etc.), eliminado, restaurado y carta restaurada.
  - Negocio y pagos: cambios de nombre, eslogan, ubicación, frase de portada, dirección, WhatsApp, logo, métodos de pago y cuentas/llaves (incluye bancos y números).
  - Usuarios: agregado, desactivado/reactivado, clave restablecida y cambio de clave propio.
  - Pedidos y cocina: pedido recibido, aceptado, enviado a cocina, marcado listo (con correo generado), entregado, anulado y reabierto.
  - Pagos y descuentos: pago parcial o pago y entrega, descuento aplicado (tipo, monto y motivo) o quitado.
  - Compras: compra registrada (con quién la reportó) y compra eliminada (solo admin).
  - Caja: apertura y cierre de caja (con ventas, efectivo, transferencia, compras y diferencia).
  - Reportes: carga/eliminación de cierres de ejemplo.
- **Filtros** por categoría (Todo, Productos, Negocio y pagos, Usuarios, Descuentos, Pedidos, Pagos, Compras, Caja y cierres, Reportes, Sistema) y botón **🖨 Imprimir historial**.
- **No tiene botón de borrar ni limpiar** y no existe API de borrado. “Reiniciar demo” (solo admin) conserva la bitácora y agrega el registro “Demo reiniciada”. En la demo, borrar los datos del navegador sí elimina todo el almacenamiento local; en producción la bitácora debe vivir en el servidor como registro append-only con retención/baja únicamente autorizada por el dueño.
- **Compras y roles:** el cajero puede **registrar** compras/gastos del turno (queda con su nombre); **quitar** compras es solo del administrador. El cajero no ve Productos, Negocio, Historial, ni Reiniciar demo; no aplica descuentos ni anula/reabre.

## Links y QR (para cuando se publique con servidor real)
- **Cliente (QR por mesa):** `https://tu-dominio.com/` o `https://tu-dominio.com/carta` → el QR de la mesa 4 apunta a `https://tu-dominio.com/carta?mesa=4` (la mesa ya llega escrita en el pedido). Se genera un QR por mesa (1, 2, 3…) y se imprime para cada mesa.
- **Caja:** `https://tu-dominio.com/caja` (o subdominio `caja.tu-dominio.com`): link privado para el PC/tablet del mostrador, protegido con usuario y clave. No se pega en pared ni se comparte con clientes.
- **Cocina:** `https://tu-dominio.com/cocina` (o `cocina.tu-dominio.com`): link para la tablet/PC de cocina; también debe pedir login (en la demo aún abre directo).
- En la **demo local** los links son `http://127.0.0.1:8766/...` y solo funcionan en este Mac; un celular no puede abrirlos ni compartir pedidos porque no hay servidor. Para publicar hacen falta: hosting del sitio + backend (Supabase/Firebase) + dominio; los QR se generan apuntando al dominio real.

## Administración de la carta: productos, precios, fotos e ingredientes (solo administrador)
1. Entra a Caja con `admin` / `RetroBull2026` y pulsa **🍔 Productos** (solo aparece para el administrador; el cajero/mesero no lo ve).
2. **Lista de productos:** 24 productos originales agrupados en Smash Burger, Rellenas, Menú Retro, Extras, Sodas y Gaseosas. Cada uno muestra foto/miniatura, nombre, precio, ingredientes y etiqueta, con botón **Editar**. Los productos que cambies llevan **Modificado** y los que agregues llevan **Nuevo**.
3. **Editar un producto:** puedes cambiar **precio**, **nombre**, **categoría**, **etiqueta/badge**, **descripción**, **imagen** (subir una foto), **ingredientes** (editar el texto de cada uno, quitar con × y sumar con “＋ Agregar ingrediente”), y en platos y extras: **¿Para cuántos?**, **¿Cuánto tarda?** y **¿Qué tomo?** (maridaje).
4. **Agregar producto:** pulsa **＋ Agregar producto**, escribe nombre, precio, categoría, descripción e ingredientes y **sube la imagen** (obligatoria en platos y extras). El plato nuevo aparece en la **carta del cliente** en su categoría, con la misma tarjeta/foto del carrusel, cinta, precio, ingredientes y filtros. Las bebidas nuevas aparecen como filas en Sodas/Gaseosas (la foto es opcional y se ve como miniatura).
5. **Imágenes:** se ajustan a máximo 900 px y se guardan comprimidas en este navegador (JPG/PNG/WEBP). La imagen de un producto se puede cambiar cuantas veces quieras.
6. **Restaurar:** en un producto original modificado aparece **↺ Restaurar original**; en uno agregado por ti, **🗑 Eliminar producto** (pide segundo toque). **↺ Restaurar carta original** devuelve todos los productos y precios originales (también pide segundo toque).
7. **Carta del cliente en vivo:** al guardar, la pestaña abierta de `cliente.html` se actualiza sin recargar (precio, foto, nombre, ingredientes y filtros). Si el cliente tenía en el carrito un producto eliminado, se descarta.
8. **Cocina y reportes:** los ingredientes nuevos recalculan los filtros (cerdo, lácteos, picante); los platos nuevos cuentan como alimentos y van a Cocina, las bebidas nuevas se excluyen de Cocina. Inventario, cierres y reportes usan el catálogo vigente (los cierres ya guardados conservan su foto histórica).
9. **Permisos:** cajero/mesero no ve el botón ni puede abrir el modal o guardar productos (solo administrador). “Reiniciar demo” borra los cambios y vuelve a la carta original.
10. **Límite de la demo:** los productos, precios e imágenes se guardan solo en `localStorage` de este navegador (no se sincroniza con otros equipos). En producción van en el servidor/base de datos y las imágenes en almacenamiento (S3, Cloudinary, etc.).

## Configuración del negocio: marca, logo, métodos de pago y cuentas/llaves (solo administrador)
En Caja, el administrador tiene el botón **⚙️ Negocio** (el cajero/mesero no lo ve) para adaptar la demo a otro negocio sin tocar código:
- **Marca:** nombre del negocio, eslogan, ubicación/sede, frase de portada, dirección y WhatsApp visible en recibos.
- **Logo:** subir logo (PNG con transparencia, JPG o WEBP), vista previa y “Usar logo original”. Se aplica en la carta del cliente, Caja (login y barra) y Cocina; los recibos, cuentas, comandas, cierres y facturas usan el nombre, eslogan, dirección y WhatsApp configurados.
- **Métodos de pago que ve el cliente:** casillas independientes para **Transferencia / pago digital** y **Efectivo**. Si desactivas uno, el cliente solo ve el otro; si desactivas Transferencia, se oculta la caja de cuentas. Debe quedar al menos uno activo.
- **Cuentas bancarias o llaves:** puedes editar la cuenta actual y **＋ Agregar cuenta o llave** (hasta 8). Cada una tiene: banco o entidad, tipo (Llave, Cuenta de ahorros, Cuenta corriente, Nequi, Daviplata, Bre-B u Otro), número de cuenta o llave, titular y nota opcional. Se pueden quitar; no permite cuentas repetidas ni activar Transferencia sin al menos una cuenta.
- Al elegir **Transferencia**, la carta del cliente muestra todas las cuentas configuradas con banco, tipo, titular, número/llave, nota y botón **Copiar cuenta / Copiar llave**.
- **En vivo:** al guardar, las pestañas abiertas del cliente, Caja y Cocina se actualizan sin recargar.
- **Restaurar demo original:** vuelve a Retro Bull, su logo, sus métodos y su cuenta/llave por defecto. “Reiniciar demo” también borra esta configuración.
- **Demo local:** la configuración se guarda en `localStorage` (`rb_demo_settings_v2`) de este navegador; en producción iría en el servidor por negocio. Los links de WhatsApp de la carta (mensajes prellenados) siguen siendo los de ejemplo de Retro Bull.

## App instalable (PWA): Caja y Cocina (cliente NO se instala)
- **Caja (admin / mesero)** y **Cocina** se pueden instalar como aplicación (PWA) en Mac, Windows, Android, iPhone/iPad:
  - **Mac Chrome/Edge:** abre `cajero.html` o `cocina.html` y pulsa **“📲 Instalar app”** en la pantalla de login/topbar (o el ícono de instalar en la barra de direcciones) → **Instalar**. Queda con ícono propio en Launchpad/Spotlight y se abre en ventana completa sin barra del navegador.
  - **Mac Safari:** menú **Archivo → Agregar al Dock…**.
  - **Android Chrome:** menú **⋮ → Instalar app** (o “Agregar a pantalla principal”).
  - **iPhone/iPad Safari:** **Compartir → Agregar a pantalla de inicio**.
- **Cliente:** sigue siendo solo **link o QR**; su página no tiene manifest, service worker ni botón de instalación. Se abre en el navegador y ya.
- **Archivos PWA:** `manifest-caja.webmanifest`, `manifest-cocina.webmanifest` (separados: “Caja” y “Cocina” con íconos propios), `sw.js` (service worker con caché de la pantalla del personal), `pwa.js` (registro del service worker + botón de instalación + ayuda si el navegador no muestra el aviso nativo), `icons/caja-*.png` y `icons/cocina-*.png`.
- **Alcance real de la demo:** la app instalada guarda los datos en `localStorage` del mismo navegador/equipo (comparte datos con las pestañas de ese navegador, no con otros equipos). El service worker cachea el shell para abrir rápido y permitir carga básica sin internet, pero **los pedidos entre dispositivos, correos reales, seguridad y facturación requieren backend**. En producción la PWA apunta a un servidor HTTPS.
- **Requisitos:** HTTPS (GitHub Pages ya lo tiene) o `localhost`/`127.0.0.1` para probar. Si se instala, el ícono “Caja” abre directo el login de Caja; “Cocina” abre directo la pantalla de cocina.

## Correos a clientes y promociones (reemplaza WhatsApp)
- Al enviar el pedido, la carta pide **correo electrónico (obligatorio)** y ofrece una casilla opcional: “Quiero recibir promociones y novedades de Retro Bull por correo”.
- Cuando un pedido pasa a **Listo** (lo marca Cocina o se actualiza el estado), se genera automáticamente un correo para el cliente:
  - Mesa o Para llevar: **“Tu pedido #… está listo”** (para llevar indica que puede pasar a recogerlo).
  - **Domicilio:** **“Tu pedido #… ya fue enviado”**, con dirección de entrega.
  - El correo incluye resumen del pedido, total y datos de contacto.
- En Caja, botón **📧 Correos** (con contador): muestra los avisos generados, el cuerpo del correo y **Abrir en tu correo** (enlace `mailto:` para revisarlo en la app de correo). También muestra la lista de **Suscriptores de promociones** (clientes que marcaron la casilla) con botón **Copiar correos de promociones**.
- **Importante (demo):** no se envía un correo real ni se usa WhatsApp; los avisos se generan y guardan en este navegador y el botón abre tu cliente de correo. En producción se envían automáticamente desde el servidor con un servicio de email (Resend, Brevo, SendGrid, Amazon SES, etc.) y dominio verificado; para promociones se debe manejar consentimiento y baja (Ley 1581 de datos en Colombia).

## Cocina: solo alimentos
- La pantalla de Cocina y la **comanda impresa** muestran solo **alimentos**; las bebidas (sodas/gaseosas) se excluyen de cocina y se listan en la nota “X bebida(s) no incluida(s)”.
- La **Cuenta de mesa** y el **recibo/factura** sí incluyen todos los productos (bebidas incluidas).

## Experiencia móvil (meseros, administrador, cocina y clientes)
- Diseño mobile-first para usar con una mano en celular:
  - **Caja (admin y mesero):** barra superior compacta con navegación deslizable, sesión y efectivo en caja visibles; botones grandes de 2 columnas; estadísticas y filtros en tiras horizontales deslizables; tarjetas de pedido con acciones grandes (primaria a todo el ancho); modales a pantalla completa con campos y botones de al menos 42–48 px de alto; el cobro, descuento, pago mixto, división de cuenta, compras, correos, reportes (con calendario), cierre y usuarios funcionan en móvil.
  - **Cocina:** comandas en tarjetas grandes, letra amplia, botón “Marcar listo” a todo el ancho y 50 px de alto.
  - **Cliente:** carta táctil con filtros y botones grandes, carrito deslizable, campo de correo y casilla de promociones cómodos.
- Probado en 390×844 y 360×800 sin scroll horizontal (se corrigió un desbordamiento causado por las tiras horizontales dentro del grid).

## Reportes con calendario
- Pestañas **Día, Semana, Mes, Año y Todo**:
  - **Día** y **Semana** despliegan un **calendario** (mes con días); se toca un día para ver ese día o su semana (lunes a domingo). Los días futuros están deshabilitados; flechas ← → para día/semana anterior o siguiente.
  - **Mes** despliega un **selector de 12 meses** y flechas de año para elegir el mes que quieras.
  - **Año** muestra un selector de años con los años disponibles.
  - **Todo** muestra el historial completo sin selector.
- El reporte abre por defecto en **Día (hoy)**; el admin puede cargar 8 cierres de ejemplo para probar todos los períodos.
- **🏆 Producto más vendido del mes:** debajo de las tarjetas del reporte aparece una tarjeta destacada con el producto #1 del mes (foto, nombre, categoría, unidades vendidas, ventas en $, % de unidades del mes y 2.° / 3.° lugar). Se calcula solo con **cierres guardados** del mes:
  - En la pestaña **Mes** muestra el mes seleccionado (por ejemplo, al elegir Noviembre de 2026 muestra el top de ese mes).
  - En **Día, Semana, Año o Todo** muestra el **mes en curso** (lo indica con “mes en curso”).
  - Si el mes no tiene ventas guardadas, lo dice claramente (“Todavía no hay ventas guardadas…”); no inventa datos.
  - El **reporte impreso** también incluye la sección “Producto más vendido de [mes]” con el top 3.

## Prueba de 4 minutos
1. Abre **Caja** y entra con `admin` / `RetroBull2026`. Abre caja con $100.000.
2. Pulsa **＋ Simular pedido** (o envía un pedido desde la carta).
3. Pulsa **Aceptar pedido**: verás la **comanda de cocina sin bebidas**. Prueba **🧾 Cuenta**: verás todos los productos con bebidas y total. Cierra cada vista previa.
4. **Enviar a cocina** → en **Cocina** pulsa **Marcar listo** → en Caja pulsa **💳 Cobrar y entregar**.
5. Aplica un **descuento** (ej. 10% cortesía), o elige **Mixto** (ej. $30.000 efectivo + resto transferencia), o **Dividir cuenta** entre 2 personas con distinto método. Cobra y entrega. Mira el **recibo** (Reimprimir recibo) y la **factura** (Ver factura).
6. Pulsa **🛒 Compras** y registra una compra en efectivo (ej. “Pan y tomate” $20.000): mira que baja el efectivo en caja. Registra otra por transferencia.
7. Pulsa **📦 Inventario** y luego **Cerrar caja**: escribe el efectivo contado, abre **🧾 Facturas del turno**, imprime el **cierre** y confirma.
8. Tras cerrar, en “Abrir caja” usa **🖨 Reimprimir cierre** y **🧾 Ver facturas**. Abre una caja nueva; en **Usuarios y claves** agrega una persona, cámbiale la clave o desactívala.

## Qué hace cada pantalla
### Carta del cliente (`cliente.html`)
- Carta actual (filtros “¿Qué no comes?”, ficha rápida, maridajes, carrito con grupo, upsell de papas y bebidas, persistencia). Cinta de demo y puente `demo-bridge.js`: al enviar, el pedido llega a Caja.
- **Precios sin signo `$`:** en toda la carta que ve el consumidor (portada, ficha, cinta, extras, bebidas, carrito y total) los valores se muestran solo con números y separador de miles (ej. `22.900`), sin el signo `$`. La caja, recibos y reportes internos sí conservan `$`. También se aplicó a la carta principal local `RETROBULL_CINEMA/` (puerto 8765).
- `?mesa=4` prefija el número de mesa (simula el QR de la mesa). En la carta se elige pago solicitado Efectivo o Transferencia; el cobro real se define en Caja.

### Caja (`cajero.html` / `cajero.js`)
- Login, apertura de caja con base, barra de sesión (efectivo en caja, ventas del turno, usuario), pedidos en vivo con filtros y tarjetas.
- Acciones por estado:
  - **Nuevo:** Aceptar pedido (abre comanda), Cuenta, Rechazar.
  - **Aceptado:** Enviar a cocina, Comanda, Cuenta, Cancelar.
  - **En cocina:** Comanda, Cuenta, Cancelar.
  - **Listo:** Cobrar y entregar, Cuenta, Comanda.
  - **Entregado:** Reimprimir recibo, Ver factura.
  - **Cancelado:** Reabrir pedido.
- Resumen del turno (base, ventas efectivo, ventas transferencia, total ventas, compras, efectivo en caja), cierres de caja y “Reiniciar demo” (borra pedidos, usuarios, turno, compras y cierres).

### Cocina (`cocina.html` / `cocina.js`)
- Columnas **En cocina** y **Listos**; letra grande; “Para:” y observaciones resaltadas; sin precios; **Marcar listo** actualiza Caja.

## Cómo funciona técnicamente (solo demo)
- `demo-shared.js`: almacén en `localStorage` y sincronización entre pestañas (`BroadcastChannel` + evento `storage`). Claves: `rb_demo_orders_v2`, `rb_demo_users_v2`, `rb_demo_shift_v2` (incluye `purchases`), `rb_demo_closures_v2`, `rb_demo_seq_v2`, `rb_demo_sim_idx_v2`.
- Sesión en `sessionStorage` (`rb_caja_auth_v2`, solo usuario).
- Pedido: `items`, `payments[]`, `split`, `discountAmount/Type/Value/Reason`, `status`, `deliveredAt/By`, `shiftId`. Los pagos llevan `method`, `amount`, `person`, `shiftId`.
- Cierre: guarda resumen, `orders`, `products`, `invoices` (snapshot completo de cada factura) y `purchases`.
- En producción: backend (Supabase/Firebase) con autenticación y reglas; la impresión automática y el resto de módulos se conectan allí.

## Supuestos y límites
- **Cajero:** PC/tablet/celular (responsive); pensado para pantalla fija.
- **Impresora:** sin marca/modelo confirmado. Impresión por diálogo del navegador; ticket/comanda/cuenta/recibo en 80 mm; factura/cierre/inventario en hoja normal. Impresión automática pendiente de definir impresora.
- **Servidor:** no hay; los datos viven solo en este navegador y equipo. Pestaña en incógnito no comparte datos.
- **Compras:** registro manual; no facturación de proveedores. **Inventario:** salida por producto; no stock físico/bodega/mermas.
- **Descuentos y anulación:** solo administrador. La **división de cuenta, pago mixto y cobro** sí los puede hacer el cajero/mesero.
- **Datos de ejemplo:** nombres, teléfonos y direcciones ficticias; precios actuales de la carta; todo marcado DEMO y sin valor fiscal.

## Capturas
En `~/Documents/PROGRAMA VANEGAS DJ/CARTAS/PAGINAS_WEB/RETROBULL_DEMO_PREVIEW_2026-12-22/`
