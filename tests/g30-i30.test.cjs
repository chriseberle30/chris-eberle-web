const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Rules = require("../preview/assets/e30-gestion-domain.js");
const app = fs.readFileSync(path.join(__dirname, "../preview/assets/gestion-v2-dollar-prices.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "../preview/gestion-v2.html"), "utf8");

test("i30 es la única sucursal operativa", () => {
  assert.deepEqual(Rules.BRANCHES, ["i30"]);
  assert.throws(() => Rules.validateOrder({ negocio: "E30", modelo: "iPhone", falla: "Prueba", total: 10 }));
  assert.equal(Rules.validateOrder({ negocio: "i30", modelo: "iPhone", falla: "Prueba", total: 10 }).negocio, "i30");
});

test("el saldo se calcula descontando pagos registrados", () => {
  assert.equal(Rules.balance({ total: 100, pagos: [{ importe: 35 }, { importe: 15 }] }), 50);
});

test("las consultas de órdenes, pagos, clientes y garantías quedan limitadas a i30", () => {
  assert.match(app, /query = query\.eq\("negocio", "i30"\)/);
  assert.match(app, /data\.orders\.filter\(order => order\.negocio === "i30"\)\.flatMap/);
  assert.match(app, /data\.claims\.filter\(x=>x\.ordenes\?\.negocio==="i30"\)/);
  assert.match(app, /\.eq\("cliente_id", client\.id\)\.eq\("negocio", "i30"\)/);
});

test("caja y ventas nuevas usan i30 sin selector de historial E30", () => {
  assert.match(app, /selectField\("Sucursal","sucursal",Rules\.BRANCHES,"i30"\)/);
  assert.match(html, /<option value="i30" selected>i30 · Moreno<\/option>/);
  assert.doesNotMatch(html, /Ver historial completo/);
});

test("reportes, ventas y costos pendientes se calculan solo con i30", () => {
  assert.match(app, /const all = data\.orders\.filter\(\(x\) => x\.negocio === "i30"/);
  assert.match(app, /data\.sales\.filter\(\(x\) => x\.sucursal === "i30"/);
  assert.match(app, /data\.orders\.filter\(x => x\.negocio === "i30" && x\.estado === "Entregado"/);
});

test("la caja separa pesos y dólares", () => {
  assert.match(app, /formatCashSums\(income\)/);
  assert.match(app, /moneda:values\.moneda==="USD"\?"USD":"ARS"/);
  assert.doesNotMatch(app, /\$\("#cash-income"\)\.textContent=money\(/);
});

test("los reportes no suman órdenes canceladas ni no reparables", () => {
  assert.match(app, /const orders = all\.filter[^\n]*!\["Cancelado", "No reparable"\]\.includes\(x\.estado\)/);
});

test("la pantalla de ingreso no permite crear cuentas", () => {
  assert.doesNotMatch(html, /signup-button/);
  assert.doesNotMatch(app, /auth\.signUp/);
});

test("un repuesto comprado no toca el stock y uno propio sí", () => {
  assert.match(app, /p_item_id: buying \? null : Number\(values\.item_id\)/);
});

test("al entregar se ofrece el mensaje y a gremio no se le pide reseña", () => {
  assert.match(app, /if \(justDelivered\) openDeliveryMessage/);
  assert.match(app, /link: kind === "listo" \? trackingUrl\(order\) : guild \? "" : settings\.i30Review/);
});

test("el comprobante no se contradice sobre la garantía", () => {
  assert.doesNotMatch(app, /cubre solo el trabajo realizado/);
  assert.match(app, /Documento no válido como factura/);
});

test("Inicio compara el día con ayer y permite ocultar los montos", () => {
  assert.match(html, /id="day-bars"/);
  assert.match(html, /id="day-hide"/);
  assert.match(app, /para igualarlo/);
  assert.doesNotMatch(app, /#home-income/);
});

test("una orden cancelada o no reparable no tiene saldo pendiente", () => {
  assert.equal(Rules.balance({ estado: "Cancelado", total: 100, pagos: [] }), 0);
  assert.equal(Rules.balance({ estado: "No reparable", total: 100, pagos: [{ importe: 20 }] }), 0);
  assert.equal(Rules.balance({ estado: "Entregado", total: 100, pagos: [{ importe: 20 }] }), 80);
});

test("guardar la configuración solo cambia lo que se tocó en este dispositivo", () => {
  const before = { i30Address: "A", i30Phone: "1", warrantyDays: 30 };
  const after = { i30Address: "B", i30Phone: "1", warrantyDays: 30 };
  const cloud = { i30Address: "A", i30Phone: "2", warrantyDays: 60, fixedCosts: [{ nombre: "Alquiler", importe: 5 }] };
  assert.deepEqual(Rules.mergeSettings(cloud, before, after), { ...cloud, i30Address: "B" });
  assert.deepEqual(Rules.mergeSettings(null, {}, { theme: "dark" }), { theme: "dark" });
});

test("un corte de conexión se distingue de un rechazo", () => {
  ["TypeError: Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "504 Gateway Time-out"].forEach((text) => assert.equal(Rules.isUncertain(new Error(text)), true, text));
  ["El pago supera el saldo pendiente.", "permission denied", ""].forEach((text) => assert.equal(Rules.isUncertain(new Error(text)), false, text));
});

test("al reintentar un pago se reconoce el que ya había entrado", () => {
  const rows = [{ id: 1, importe: "50.00", medio: "Efectivo" }, { id: 2, importe: 50, medio: "Efectivo" }];
  assert.equal(Rules.findSavedPayment(rows, [1], { importe: "50", medio: "Efectivo" }).id, 2);
  assert.equal(Rules.findSavedPayment(rows, [1, 2], { importe: "50", medio: "Efectivo" }), null);
  assert.equal(Rules.findSavedPayment(rows, [1], { importe: "50", medio: "Tarjeta" }), null);
});

test("editar una orden no borra lo que el formulario no muestra", () => {
  assert.match(app, /delete payload\.trabajo_realizado; delete payload\.garantia_condiciones/);
  assert.match(app, /payload\.telefono = values\.gremio_telefono/);
});

test("los listados no tienen un tope fijo que recorte los totales", () => {
  assert.doesNotMatch(app, /\.limit\((500|1000|1500|2000|3000)\)\.?\s*,/);
  assert.match(app, /fetchPages\(\(\) => ordersQuery\(trash, search\)\)/);
});

test("todas las pantallas del menú tienen título", () => {
  const titles = app.match(/const titles = \{([^}]*)\}/)[1];
  [...html.matchAll(/data-view="(\w+)"/g)].forEach(([, view]) => assert.match(titles, new RegExp(`${view}:`), view));
});

test("el diseño de pantalla no alcanza a lo que se imprime", () => {
  const screen = fs.readFileSync(path.join(__dirname, "../preview/assets/gestion-v2-dollar-prices.css"), "utf8");
  assert.match(html, /gestion-v2-dollar-prices\.css\?v=\d+" media="screen"/);
  assert.match(html, /gestion-v2-print\.css/);
  assert.doesNotMatch(screen, /@media print/);
  assert.ok(screen.split("!important").length - 1 <= 1);
});

test("un listado que falla no se confunde con uno vacío", () => {
  assert.match(app, /emptyState\("orders", "No hay órdenes activas/);
  assert.match(app, /data-retry/);
});

const sample = { cliente: "Ana", equipo: "iPhone 13", orden: 7, saldo: "$ 10", garantia: "01/02/2027", condiciones: "No cubre golpes.", link: "https://x.test", direccion: "Calle 1", horario: "9 a 18" };
test("los mensajes completan sus datos y omiten el párrafo que quedó sin dato", () => {
  assert.equal(Rules.fillMessage("Hola {cliente}, tu {equipo}.\n\nSaldo: {saldo}\n\nChau", sample), "Hola Ana, tu iPhone 13.\n\nSaldo: $ 10\n\nChau");
  assert.equal(Rules.fillMessage("Hola {cliente}, tu {equipo}.\n\nSaldo: {saldo}\n\nChau", { ...sample, cliente: "", saldo: "" }), "Hola, tu iPhone 13.\n\nChau");
  Object.values(Rules.DEFAULT_MESSAGES).forEach((text) => assert.doesNotMatch(Rules.fillMessage(text, sample), /[{}]/));
});

test("un dato inexistente o privado no se puede usar en un mensaje", () => {
  assert.deepEqual(Rules.unknownVariables("{cliente} {costo} {notas} {costo}"), ["{costo}", "{notas}"]);
  assert.equal(Rules.fillMessage("Dato {costo}", { ...sample, costo: 500 }), "Dato {costo}");
});

test("la garantía predeterminada depende del tipo de trabajo", () => {
  const settings = { warrantyDays: 30, warranty_pantalla: "90", warranty_software: "0", warranty_bateria: "" };
  assert.equal(Rules.warrantyFor(settings, "Pantalla"), 90);
  assert.equal(Rules.warrantyFor(settings, "Batería"), 30);
  assert.equal(Rules.warrantyFor(settings, "Software"), 0);
  assert.equal(Rules.warrantyFor(settings, "Software, Pantalla"), 90);
  assert.equal(Rules.warrantyFor(settings, "Otra cosa"), 30);
  assert.equal(Rules.warrantyFor({}, ""), 30);
  assert.equal(Rules.warrantyFor({ warrantyDays: 0 }, ""), 0);
});
