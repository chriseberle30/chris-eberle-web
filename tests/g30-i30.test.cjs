const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Rules = require("../preview/assets/e30-gestion-domain.js");
const app = fs.readFileSync(path.join(__dirname, "../preview/assets/gestion-v2-dollar-prices.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "../preview/gestion-v2.html"), "utf8");

// Diciembre inventado: 3 entregas (una en dólares, una sin costo), un repuesto comprado, alquiler pagado y datos de E30 que no deben sumar.
const on = (day) => new Date(2026, 11, day, 12).toISOString();
const job = (id, extra) => ({ id, negocio: "i30", tipo: "Particular", cliente: "Ana", modelo: "iPhone 13", falla: "Pantalla", moneda: "ARS", estado: "Entregado", creada: on(1), entregada: on(10), costos_cargados: true, total: 0, costo: 0, pagos: [], ...extra });
const move = (tipo, importe, concepto, categoria, extra) => ({ tipo, importe, concepto, categoria, sucursal: "i30", moneda: "ARS", creado: on(10), ...extra });
const base = {
  orders: [
    job(1, { total: 100000, costo: 40000, pagos: [{ importe: 70000 }] }),
    job(2, { total: 100, costo: 30, moneda: "USD", falla: "Batería", tipo: "Gremio", gremio: "Taller Sur", entregada: on(12) }),
    job(3, { total: 50000, costos_cargados: false, entregada: on(15), pagos: [{ importe: 50000 }] }),
    job(4, { total: 90000, estado: "Listo", entregada: null }), job(5, { total: 80000, estado: "Cancelado" }), job(6, { total: 80000, estado: "No reparable" }),
    job(7, { total: 999999, negocio: "E30" }), job(8, { total: 20000, costo: 5000, entregada: new Date(2026, 10, 20).toISOString(), pagos: [{ importe: 20000 }] }),
  ],
  cash: [
    move("Ingreso", 70000, "Pago orden #1", "Reparación"), move("Ingreso", 50000, "Pago orden #3", "Reparación"), move("Ingreso", 20, "Pago orden #2", "Reparación", { moneda: "USD" }), move("Ingreso", 10000, "Venta #1", "Ventas"),
    move("Egreso", 40000, "Módulo iPhone 13", "Repuestos", { orden_id: 1 }), move("Egreso", 200000, "Alquiler diciembre", "Gastos del local"), move("Egreso", 6000, "Café", "Gastos del local"), move("Egreso", 999999, "Alquiler", "Gastos", { sucursal: "E30" }),
  ],
  sales: [{ id: 1, sucursal: "i30", total: 10000, costo_total: 4000, creado: on(10) }, { id: 2, sucursal: "E30", total: 999999, costo_total: 0, creado: on(10) }],
  fixedCosts: [{ nombre: "Alquiler del local", importe: 200000 }], rate: 1000, start: new Date(2026, 11, 1), end: new Date(2027, 0, 1),
};
const report = (extra) => Rules.financeReport({ ...base, ...extra });

test("plata en caja: cobrado menos repuestos menos gastos", () => {
  assert.deepEqual(report().cash, { collected: 150000, parts: 40000, expenses: 206000, left: -96000 });
});

test("ganancia: el repuesto comprado y el gasto fijo pagado se restan una sola vez", () => {
  const { profit } = report();
  assert.equal(profit.jobsTotal, 200000); assert.equal(profit.jobsCost, 70000);
  assert.equal(profit.gross, 136000); assert.equal(Math.round(profit.fixed), 200000); assert.equal(profit.others, 6000);
  assert.equal(Math.round(profit.net), -70000);
  const unpaid = report({ cash: base.cash.filter((x) => !/Alquiler/.test(x.concepto)) }).profit;
  assert.equal(Math.round(unpaid.net), Math.round(profit.net));
});

test("sin costo cargado no cuenta como ganancia y sin cotización no se inventa un total", () => {
  assert.deepEqual(report().uncosted.map((x) => x.id), [3]);
  assert.ok(Number.isNaN(report({ rate: 0 }).profit.gross));
  assert.ok(Number.isNaN(report({ rate: 0 }).cash.collected));
});

test("los gastos fijos se reparten por día en períodos cortos", () => {
  const costs = [{ nombre: "Alquiler", importe: 310000 }];
  assert.equal(Math.round(Rules.fixedCostsBetween(costs, new Date(2026, 11, 7), new Date(2026, 11, 14))), 70000);
  assert.equal(Math.round(Rules.fixedCostsBetween(costs, new Date(2026, 11, 1), new Date(2027, 1, 1))), 620000);
});

test("los períodos comparan contra la misma cantidad de días", () => {
  const now = new Date(2026, 11, 29, 15), show = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const range = (...args) => { const r = Rules.periodRange(...args); return [r.start, r.end, r.before.start, r.before.end].map(show); };
  assert.deepEqual(range("hoy", 0, now), ["2026-12-29", "2026-12-30", "2026-12-28", "2026-12-29"]);
  assert.deepEqual(range("semana", 0, now), ["2026-12-28", "2027-1-4", "2026-12-21", "2026-12-23"]);
  assert.deepEqual(range("mes", 0, now), ["2026-12-1", "2027-1-1", "2026-11-1", "2026-11-30"]);
  assert.deepEqual(range("mes", -1, now), ["2026-11-1", "2026-12-1", "2026-10-1", "2026-11-1"]);
  assert.deepEqual(range("rango", 0, now, "2026-12-01", "2026-12-10"), ["2026-12-1", "2026-12-11", "2026-11-21", "2026-12-1"]);
  assert.deepEqual(range("mes", 0, new Date(2027, 2, 31)), ["2027-3-1", "2027-4-1", "2027-2-1", "2027-3-1"]);
});

test("desglose por trabajo, modelo y gremio con cantidad y promedio", () => {
  const short = (by) => Rules.groupProfit(report().costed, by, 1000).map((x) => [x.name, x.count, x.profit, x.average]);
  assert.deepEqual(short("trabajo"), [["Batería", 1, 70000, 70000], ["Pantalla", 1, 60000, 60000]]);
  assert.deepEqual(short("modelo"), [["iPhone 13", 2, 130000, 65000]]);
  assert.deepEqual(short("gremio"), [["Taller Sur", 1, 70000, 70000]]);
});

test("quién debe: solo equipos entregados, sin mezclar monedas y desde la más vieja", () => {
  const { people, inShop } = Rules.debtors(base.orders);
  assert.deepEqual(people.map((x) => [x.name, x.owed]), [["Ana", { ars: 30000, usd: 0 }], ["Taller Sur", { ars: 0, usd: 100 }]]);
  assert.equal(people[0].since, on(10)); assert.deepEqual(inShop.map((x) => x.id), [4]);
});

test("el Excel del cierre es un zip válido y no ejecuta fórmulas", () => {
  const bytes = require("../preview/assets/gestion-v2-xlsx.js").build([{ name: "Hoja", rows: [["=1+1", 12.5, new Date(2026, 11, 29)]] }]);
  const text = Buffer.from(bytes).toString("utf8");
  assert.equal(text.slice(0, 2), "PK"); assert.match(text, /<t xml:space="preserve">=1\+1<\/t>/); assert.doesNotMatch(text, /<f>/);
  assert.match(text, /<v>46385<\/v>/);
});

test("el buscador general encuentra por cliente, teléfono, modelo, IMEI y número", () => {
  const orders = [
    job(106, { cliente: "José Pérez", telefono: "11 5555-1234", imei: "350000000001060", modelo: "iPhone 13" }),
    job(1060, { cliente: "Mía", telefono: "1144440000", modelo: "iPhone 11" }), job(9, { negocio: "E30", cliente: "José Pérez" }),
  ];
  const clients = [{ id: "a", nombre: "José Pérez", telefono: "1155551234" }], find = (q) => Rules.searchAll(orders, clients, q).orders.map((x) => x.id);
  assert.deepEqual(find("#106"), [106]); assert.deepEqual(find("perez 13"), [106]); assert.deepEqual(find("5555 1234"), [106]);
  assert.deepEqual(find("(11) 5555-1234"), [106]); assert.deepEqual(find("0001060"), [106]); assert.deepEqual(find("iphone"), [1060, 106]);
  assert.deepEqual(find("zzz"), []); assert.deepEqual(find(" "), []); assert.equal(Rules.searchAll(orders, clients, "1155551234").clients.length, 1);
});

test("historial del cliente: equipos, gastado y garantías vigentes", () => {
  const s = Rules.customerSummary([
    job(1, { imei: "35", entregada: on(20), garantia_dias: 9, total: 100, pagos: [{ importe: 60 }] }), job(2, { imei: "35", entregada: on(1), garantia_dias: 5, total: 50, pagos: [{ importe: 50 }] }),
    job(3, { modelo: "iPhone 11", entregada: on(28), garantia_dias: 0 }), job(4, { estado: "Cancelado", entregada: on(28), total: 900, pagos: [{ importe: 900 }] }),
    job(5, { negocio: "E30", entregada: on(28), total: 900, pagos: [{ importe: 900 }] }), job(6, { moneda: "USD", entregada: on(28), total: 20, pagos: [{ importe: 20 }] }),
  ], new Date(2026, 11, 29, 20));
  assert.deepEqual(s.spent, { ars: 110, usd: 20 }); assert.deepEqual(s.owed, { ars: 40, usd: 0 });
  assert.deepEqual(s.warranties.map((x) => x.order.id), [1, 6]); assert.deepEqual(s.devices.map((x) => [x.model, x.orders.length]), [["iPhone 13", 2], ["iPhone 11", 1], ["iPhone 13", 2]]);
});

test("cuenta del gremio: un cobro salda del equipo más viejo al más nuevo", () => {
  const guild = { tipo: "Gremio", gremio: "Taller Sur" };
  const orders = [job(3, { ...guild, total: 100, entregada: on(9) }), job(1, { ...guild, gremio: "taller  sur", total: 50.5, entregada: on(3), pagos: [{ importe: 20 }] }), job(2, { ...guild, total: 10, moneda: "USD" }), job(4, { ...guild, total: 70, estado: "Listo" }), job(5, { ...guild, total: 70, estado: "Cancelado" })];
  const [account, ...others] = Rules.guildAccounts(orders);
  assert.equal(others.length, 0); assert.deepEqual(account.owed, { ars: 130.5, usd: 10 }); assert.deepEqual(account.inShop, { ars: 70, usd: 0 }); assert.equal(account.since, on(3));
  const split = (value, list = [orders[0], orders[1]]) => Rules.splitPayment(list, value).map((x) => [x.order.id, x.importe]);
  assert.deepEqual(split(130.5), [[1, 30.5], [3, 100]]); assert.deepEqual(split(40), [[1, 30.5], [3, 9.5]]); assert.deepEqual(split(30), [[1, 30]]);
  assert.throws(() => split(131), /supera/); assert.throws(() => split(0), /mayor que cero/); assert.throws(() => split(5, []), /al menos/); assert.throws(() => split(5, [orders[0], orders[2]]), /por separado/);
});

test("pesos recibidos por una orden en dólares", () => {
  assert.equal(Rules.pesosToUsd(90000, 1500, 100), 60); assert.equal(Rules.pesosToUsd(50000, 1515, 33.01), 33.01);
  assert.throws(() => Rules.pesosToUsd(0, 1500, 100), /pesos/); assert.throws(() => Rules.pesosToUsd(1000, 0, 100), /cotización/);
});

test("el mes en curso muestra lo que falta; el terminado, la ganancia o pérdida final", () => {
  assert.deepEqual(Rules.profitResult(-550000, true), { label: "Te falta para cubrir el mes", value: 550000, tone: "" });
  assert.deepEqual(Rules.profitResult(8000, true), { label: "Ya te quedan", value: 8000, tone: "good" });
  assert.deepEqual(Rules.profitResult(-550000, false), { label: "Queda de ganancia", value: -550000, tone: "bad" });
  assert.deepEqual(Rules.profitResult(8000, false), { label: "Queda de ganancia", value: 8000, tone: "" });
  assert.ok(Number.isNaN(Rules.profitResult(NaN, true).value));
});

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
  assert.match(app, /data\.claims\.filter\(x=>x\.ordenes\?\.negocio==="i30"\)/);
  assert.match(app, /\.eq\("cliente_id", client\.id\)\.eq\("negocio", "i30"\)/);
});

test("caja y ventas nuevas usan i30 sin selector de historial E30", () => {
  assert.match(app, /selectField\("Sucursal","sucursal",Rules\.BRANCHES,"i30"\)/);
  assert.match(html, /<option value="i30" selected>i30 · Moreno<\/option>/);
  assert.doesNotMatch(html, /Ver historial completo/);
});

test("reportes, ventas y costos pendientes se calculan solo con i30", () => {
  const f = report();
  [...f.delivered, ...Rules.debtors(base.orders).people.flatMap((x) => x.rows)].forEach((x) => assert.equal(x.negocio, "i30"));
  [...f.income, ...f.parts, ...f.expenses, ...f.sales].forEach((x) => assert.equal(x.sucursal, "i30"));
  assert.match(app, /data\.orders\.filter\(x => x\.negocio === "i30" && x\.estado === "Entregado"/);
});

test("la caja separa pesos y dólares", () => {
  assert.match(app, /formatCashSums\(income\)/);
  assert.match(app, /moneda:values\.moneda==="USD"\?"USD":"ARS"/);
  assert.doesNotMatch(app, /\$\("#cash-income"\)\.textContent=money\(/);
});

test("los reportes no suman órdenes canceladas ni no reparables", () => {
  assert.deepEqual(report().delivered.map((x) => x.id), [1, 2, 3]);
  const debts = Rules.debtors(base.orders);
  assert.ok(![...debts.people.flatMap((x) => x.rows), ...debts.inShop].some((x) => ["Cancelado", "No reparable"].includes(x.estado)));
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

// ---- iPhones para vender (datos inventados) ----
const phone = (extra) => ({ id: 1, modelo: "iPhone 13", capacidad: "128 GB", color: "Azul", condicion: "Usado", bateria: 87, imei: "350000000000011", detalles: "Marca leve", notas: "INTERNO", costo: 300, costo_moneda: "USD", precio: 450, precio_moneda: "USD", ...extra });
const soldPhone = (extra) => phone({ vendido: on(10), cliente: "Ana", cliente_id: "c1", venta_precio: 450, venta_moneda: "USD", venta_cotizacion: 1000, tomado_valor: 150, garantia_dias: 30, equipo_pagos: [{ importe: 200 }], ...extra });

test("iPhone vendido: el equipo tomado cuenta como pago y el resto es deuda", () => {
  const sale = Rules.phoneSale(soldPhone());
  assert.equal(Rules.balance(sale), 100); assert.equal(sale.total - sale.costo_total, 150);
  const { people } = Rules.debtors([...base.orders, sale]), ana = people.find((x) => x.key === "cc1");
  assert.deepEqual(ana.owed, { ars: 0, usd: 100 });
  assert.equal(Rules.warrantyEnd(sale).toDateString(), new Date(2027, 0, 9).toDateString());
});
test("iPhone: el costo en otra moneda se convierte con la cotización de la venta", () => {
  assert.equal(Rules.phoneSale(soldPhone({ venta_moneda: "ARS", venta_precio: 450000 })).costo_total, 300000);
  assert.equal(Rules.phoneSale(soldPhone({ costo: 300000, costo_moneda: "ARS" })).costo_total, 300);
});
test("Reportes: la venta de iPhones suma aparte y la compra no se resta dos veces", () => {
  const buy = move("Egreso", 300, "Compra iPhone 13", "Compra de equipos", { moneda: "USD", equipo_id: 1 });
  const before = report(), after = report({ phones: [Rules.phoneSale(soldPhone())], cash: [...base.cash, buy] });
  assert.equal(after.profit.gross - before.profit.gross, 150000); assert.equal(after.profit.others, before.profit.others);
  assert.equal(after.cash.parts - before.cash.parts, 300000); assert.equal(after.profit.jobsTotal, before.profit.jobsTotal);
});
test("iPhone: cobro en otra moneda, redondeo y tope", () => {
  const pay = (cobrado, moneda, sale, due) => Rules.phonePayment({ cobrado, moneda, cotizacion: 1500, medio: "Efectivo" }, sale, due);
  assert.equal(pay(300000, "ARS", "USD", 300).importe, 200); assert.equal(pay(153.33, "USD", "ARS", 230000).importe, 230000); assert.equal(pay(100, "USD", "USD", 300).cotizacion, null);
  assert.throws(() => pay(301, "USD", "USD", 300), /supera/); assert.throws(() => Rules.phonePayment({ cobrado: 100, moneda: "ARS", cotizacion: "", medio: "Efectivo" }, "USD", 300), /cotización/);
});
test("iPhone: valida los datos y la lista para clientes no muestra costo, IMEI ni notas", () => {
  assert.throws(() => Rules.validatePhone(phone({ bateria: 101 })), /batería/); assert.throws(() => Rules.validatePhone(phone({ modelo: " " })), /modelo/); assert.throws(() => Rules.validatePhone(phone({ costo: "" })), /costó/);
  const text = Rules.phoneListText([phone(), phone({ modelo: "iPhone 14" })], (v, c) => `${c} ${v}`);
  assert.match(text, /──/); assert.doesNotMatch(text, /300|3500|INTERNO/);
  assert.equal(Rules.searchPhones([soldPhone()], "000011").length, 1); assert.equal(Rules.searchPhones([soldPhone()], "13 azul").length, 1);
});
test("iPhone: colores de fábrica según el modelo, desde el 11", () => {
  assert.deepEqual(Rules.phoneColors("iPhone 15 Pro Max"), Rules.phoneColors("15pm")); assert.ok(Rules.phoneColors("13").includes("Medianoche")); assert.ok(Rules.phoneColors("iPhone 13 Pro 128 GB").includes("Azul sierra"));
  ["11", "11 Pro", "12 mini", "14 Plus", "16e", "17", "iPhone Air", "18 Pro"].forEach((x) => assert.ok(Rules.phoneColors(x).length, x));
  ["iPhone X", "iPhone 8", "Samsung A54", "", "constructor"].forEach((x) => assert.deepEqual(Rules.phoneColors(x), [], x));
});
test("iPhone: capacidades de fábrica según el modelo", () => {
  assert.deepEqual(Rules.phoneStorage("iPhone 11 Pro"), ["64 GB", "256 GB", "512 GB"]); assert.deepEqual(Rules.phoneStorage("15 pro max"), ["256 GB", "512 GB", "1 TB"]);
  assert.ok(Rules.phoneStorage("17 Pro Max").includes("2 TB")); assert.ok(!Rules.phoneStorage("17 Pro").includes("2 TB")); assert.deepEqual(Rules.phoneStorage("iPhone X"), []);
  ["11", "11 Pro", "11 Pro Max", "SE 2020", "SE 2022", "12", "12 mini", "12 Pro", "12 Pro Max", "13", "13 mini", "13 Pro", "13 Pro Max", "14", "14 Plus", "14 Pro", "14 Pro Max", "15", "15 Plus", "15 Pro", "15 Pro Max", "16", "16 Plus", "16 Pro", "16 Pro Max", "16e", "17", "17 Pro", "17 Pro Max", "17e", "Air", "18 Pro", "18 Pro Max"]
    .forEach((x) => assert.ok(Rules.phoneStorage(x).length && Rules.phoneColors(x).length, x));
});
test("Restaurar: reconoce un respaldo y ofrece solo lo que falta", () => {
  const made = "2026-12-01T10:00:00.123456+00:00";
  const full = () => ({
    clients: [{ id: "c1", nombre: "Ana", creada: made }], prices: [], claims: [], stockItems: [], phones: [], phonePayments: [], stockMoves: [], settings: { i30Name: "i30" },
    orders: [{ id: 1, negocio: "i30", modelo: "13", total: 100, creada: made, cliente_id: "c1", pagos: [{ id: 7, orden_id: 1, importe: 40, creado: made }] }], trash: [], sales: [],
    cash: [{ id: 9, orden_id: 1, pago_id: 7, importe: 40, creado: made }, { id: 10, tipo: "Egreso", importe: 5, creado: made }, { id: 11, tipo: "Egreso", importe: 6, creado: made }, { id: 12, sucursal: "E30", importe: 7, creado: made }],
    orderParts: [{ id: 3, orden_id: 1, caja_id: 10, creado: made }], orderHistory: [{ id: 4, orden_id: 1, creado: made }],
  });
  const empty = () => Object.fromEntries(Object.keys(full()).map((key) => [key, key === "settings" ? null : []]));
  assert.throws(() => Rules.readBackup("hola"), /no es un respaldo/); assert.throws(() => Rules.readBackup('{"app":"Gestion30","data":{}}'), /completo/);
  assert.equal(Rules.readBackup(JSON.stringify({ app: "Gestion30", data: full() })).data.orders.length, 1);
  assert.deepEqual(Rules.restorePlan(full(), full()).groups, []); assert.equal(Rules.restorePlan(full(), full()).settings, null);
  const all = Rules.restorePlan(full(), empty()), { rows } = Rules.restorePayload(all, all.groups.flatMap((x) => x.units));
  assert.deepEqual(all.groups.map((x) => x.key), ["clientes", "ordenes", "caja_movimientos", "historial"]); assert.ok(all.settings);
  assert.deepEqual(Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, list.length])), { clientes: 1, ordenes: 1, pagos: 1, caja_movimientos: 4, orden_repuestos: 1, orden_historial: 1 });
  // Sin tildar el cliente, la orden igual lo trae: no puede quedar suelta.
  assert.equal(Rules.restorePayload(all, all.groups.find((x) => x.key === "ordenes").units).rows.clientes.length, 1);
  const other = full(); other.orders[0].creada = "2025-01-01T00:00:00Z"; assert.ok(Rules.restorePlan(full(), other).clash);
  const unpaid = full(); unpaid.orders[0].pagos = []; unpaid.cash = unpaid.cash.filter((x) => x.id !== 9);
  const payment = Rules.restorePlan(full(), unpaid).groups; assert.equal(payment.length, 1); assert.equal(payment[0].key, "pagos"); assert.equal(payment[0].checked, false);
  unpaid.orders[0].pagos = [{ id: 8, orden_id: 1, importe: 90, creado: made }]; assert.equal(Rules.restorePlan(full(), unpaid).groups.length, 0); assert.ok(Rules.restorePlan(full(), unpaid).skipped > 0);
  const noPart = full(); noPart.orderParts = []; noPart.cash = noPart.cash.filter((x) => x.id !== 10); assert.equal(Rules.restorePlan(full(), noPart).groups.length, 0);
});
test("Presupuesto de iPhone: cuentas, validez y mensaje sin datos internos", () => {
  const now = new Date("2026-12-29T15:00:00-03:00"), input = { cliente: "Ana Prueba", modelo: "iPhone 15", capacidad: "128 GB", condicion: "Usado", costo: "520", precio: "600", moneda: "USD", garantia_dias: "30", horas: "24", notas: "MAYORISTA SECRETO", toma: "on", toma_modelo: "iPhone 12", toma_capacidad: "64 GB", toma_bateria: "82", toma_valor: "180", sena: "50" };
  const row = Rules.validateQuote(input, 1500, now), format = (value, currency) => `${currency} ${value}`;
  assert.equal(Rules.quoteDue(row), 420); assert.equal(Rules.quotePesos(row, 420), 630000); assert.equal(row.vence, "2026-12-30T18:00:00.000Z");
  const text = Rules.quoteText(row, { shop: "i30", format, date: () => "mañana" });
  assert.match(text, /Diferencia a pagar: USD 420/); assert.match(text, /ARS 630000/); assert.match(text, /se confirma cuando lo revisamos/); assert.doesNotMatch(text, /520|SECRETO|80 /);
  const plain = Rules.validateQuote({ ...input, toma: "", costo: "", sena: "" }, 0, now); assert.equal(plain.costo, null); assert.equal(plain.toma_valor, 0); assert.equal(plain.toma_modelo, null); assert.match(Rules.quoteText(plain, { shop: "i30", format, date: () => "" }), /Total: USD 600/);
  assert.throws(() => Rules.validateQuote({ ...input, toma_valor: "700" }, 1500), /valer más/); assert.throws(() => Rules.validateQuote({ ...input, precio: "" }, 1500), /precio/); assert.throws(() => Rules.validateQuote({ ...input, sena: "500" }, 1500), /seña/); assert.throws(() => Rules.validateQuote({ ...input, toma_modelo: "" }, 1500), /modelo/);
  const quote = { ...row, clave: "k" }; assert.equal(Rules.quoteState(quote, [], now), "Vigente"); assert.equal(Rules.quoteState(quote, [], new Date("2026-12-31T00:00:00Z")), "Vencido"); assert.equal(Rules.quoteState(quote, [{ vendido: "x", clave_venta: "k" }], now), "Vendido"); assert.equal(Rules.quoteState(quote, [{ vendido: null, clave_venta: null }], now), "Vigente");
});
