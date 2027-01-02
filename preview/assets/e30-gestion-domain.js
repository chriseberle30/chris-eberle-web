/* Reglas compartidas de validación y presentación para Gestión E30. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.E30Gestion = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const BRANCHES = ["i30"];
  const ORDER_STATES = ["Recibido", "Pendiente", "Esperando repuesto", "En reparación", "Listo", "Entregado", "No reparable", "Cancelado"];
  const PAYMENT_METHODS = ["Efectivo", "Transferencia", "Mercado Pago", "Tarjeta"];
  const clean = (value) => String(value ?? "").trim();
  const amount = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : NaN;
  };
  const normalizedPhone = (value) => clean(value).replace(/\D/g, "");
  function validateClient(input) {
    const nombre = clean(input.nombre);
    if (nombre.length < 2) throw new Error("Ingresá el nombre del cliente.");
    if (nombre.length > 120) throw new Error("El nombre supera los 120 caracteres.");
    const telefono = clean(input.telefono);
    if (telefono.length > 40) throw new Error("El teléfono supera los 40 caracteres.");
    const email = clean(input.email);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("El email no tiene un formato válido.");
    return { nombre, telefono: telefono || null, email: email || null, notas: clean(input.notas) || null };
  }
  function validateOrder(input) {
    const branch = clean(input.negocio);
    if (!BRANCHES.includes(branch)) throw new Error("Elegí una sucursal válida.");
    const modelo = clean(input.modelo);
    const falla = clean(input.falla);
    if (!modelo) throw new Error("Ingresá el modelo del equipo.");
    if (!falla) throw new Error("Describí la falla.");
    const total = amount(input.total);
    const deposit = amount(input.sena || 0);
    const moneda = clean(input.moneda || "ARS");
    if (!["ARS", "USD"].includes(moneda)) throw new Error("Elegí una moneda válida.");
    if (!Number.isFinite(total) || total < 0) throw new Error("El total debe ser cero o mayor.");
    if (!Number.isFinite(deposit) || deposit < 0 || deposit > total) throw new Error("La seña debe estar entre cero y el total.");
    return { negocio: branch, modelo, falla, total, sena: deposit, moneda };
  }
  function validatePayment(input, balance) {
    const importe = amount(input.importe);
    if (!Number.isFinite(importe) || importe <= 0) throw new Error("El pago debe ser mayor que cero.");
    if (importe > amount(balance) + 0.0001) throw new Error("El pago supera el saldo pendiente.");
    const medio = clean(input.medio);
    if (!PAYMENT_METHODS.includes(medio)) throw new Error("Elegí un medio de pago válido.");
    return { importe, medio };
  }
  function paid(order) { return (order.pagos || []).reduce((sum, item) => sum + (Number(item.importe) || 0), 0); }
  // Canceladas y no reparables no se cobran: nunca tienen saldo pendiente.
  function isVoid(order) { return ["Cancelado", "No reparable"].includes(order?.estado); }
  function balance(order) { return isVoid(order) ? 0 : Math.max(0, (Number(order.total) || 0) - paid(order)); }
  // Parte de lo último guardado en la nube y aplica solo lo que se cambió en este formulario.
  function mergeSettings(saved, before, after) {
    const merged = { ...(saved || {}) };
    Object.keys(after).forEach((key) => { if (String(after[key] ?? "") !== String(before?.[key] ?? "")) merged[key] = after[key]; });
    return merged;
  }
  // Sin respuesta del servidor no se sabe si guardó o no.
  function isUncertain(error) { return /failed to fetch|load failed|networkerror|network request failed|network connection|timed? ?out|aborted|gateway/i.test(String(error?.message || error || "")); }
  function findSavedPayment(rows, knownIds, payment) {
    const known = new Set((knownIds || []).map(String));
    return (rows || []).find((row) => !known.has(String(row.id)) && amount(row.importe) === amount(payment.importe) && row.medio === payment.medio) || null;
  }
  // Mensajes: si un dato está vacío, no sale el párrafo que lo usa (por ejemplo, el saldo cuando ya pagó).
  const MESSAGE_VARIABLES = ["cliente", "equipo", "saldo", "garantia", "condiciones", "link", "direccion", "horario", "orden"];
  const DEFAULT_MESSAGES = {
    listo: "Hola {cliente}, tu {equipo} ya está listo para retirar.\n\nSaldo a pagar: {saldo}\n\nTe esperamos en {direccion}.\n\nHorario: {horario}\n\n¿Cuándo pasás?\nOrden #{orden}",
    entrega: "Hola {cliente}, ¡gracias por confiar en i30!\n\nTu {equipo} tiene garantía hasta el {garantia}. {condiciones}\n\n¿Nos dejás tu opinión en Google? Es un minuto y nos ayuda mucho:\n{link}\n\nCualquier cosa, escribinos por acá.\nOrden #{orden}",
  };
  function unknownVariables(template) { return [...new Set((String(template || "").match(/\{[^{}\n]*\}/g) || []).filter((x) => !MESSAGE_VARIABLES.includes(x.slice(1, -1))))]; }
  function fillMessage(template, values) {
    const value = (name) => clean(values[name]);
    return String(template || "").replace(/\r/g, "").split(/\n\s*\n/)
      .filter((part) => !MESSAGE_VARIABLES.some((name) => name !== "cliente" && part.includes(`{${name}}`) && !value(name)))
      .map((part) => (value("cliente") ? part : part.replace(/ ?\{cliente\}/g, "")).replace(/\{(\w+)\}/g, (all, name) => MESSAGE_VARIABLES.includes(name) ? value(name) : all).trim())
      .filter(Boolean).join("\n\n");
  }
  // Garantía por tipo de trabajo. Si la orden tiene varios, vale la más larga; sin dato propio, la general.
  const JOB_TYPES = [
    { key: "pantalla", label: "Pantalla", test: /pantalla|modulo|display/ },
    { key: "bateria", label: "Batería", test: /bateria/ },
    { key: "tapa", label: "Tapa trasera", test: /tapa|cristal trasero|vidrio trasero/ },
    { key: "carga", label: "Carga y pin", test: /no carga|\bpin\b|flex de carga/ },
    { key: "camara", label: "Cámara", test: /camara/ },
    { key: "placa", label: "Placa y encendido", test: /placa|no enciende|reinicia/ },
    { key: "audio", label: "Audio", test: /audio|parlante|auricular|microfono/ },
    { key: "faceid", label: "Face ID", test: /face ?id/ },
    { key: "software", label: "Software y mantenimiento", test: /software|limpieza|mantenimiento/ },
  ];
  const plain = (value) => clean(value).toLocaleLowerCase("es-AR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  function jobTypes(fault) { return JOB_TYPES.filter((type) => type.test.test(plain(fault))).map((type) => type.key); }
  function warrantyFor(settings, fault) {
    const days = (value) => value == null || clean(value) === "" || !Number.isFinite(Number(value)) ? null : Math.max(0, Math.round(Number(value)));
    const general = days(settings?.warrantyDays) ?? 30;
    const types = jobTypes(fault);
    return types.length ? Math.max(...types.map((key) => days(settings?.[`warranty_${key}`]) ?? general)) : general;
  }
  // ---- Ganancias ----
  // Dos cuentas distintas, y en cada una el repuesto y el gasto fijo se restan una sola vez:
  //   Plata en caja: lo que entró menos lo que salió, según Caja.
  //   Ganancia: trabajos entregados menos sus costos, menos los gastos del negocio. Los repuestos comprados y los
  //   gastos fijos pagados que figuran en Caja no se vuelven a restar: ya están en el costo de la orden y en los gastos fijos.
  const sumMoney = (rows, getter) => rows.reduce((sum, row) => { const value = Number(getter(row)) || 0; if ((row?.moneda || "ARS") === "USD") sum.usd += value; else sum.ars += value; return sum; }, { ars: 0, usd: 0 });
  const toPesos = (sums, rate) => sums.usd ? (rate > 0 ? sums.ars + sums.usd * rate : NaN) : sums.ars;
  const orderProfit = (order) => (Number(order.total) || 0) - (Number(order.costo) || 0);
  const isPartPurchase = (row) => Boolean(row.orden_id || row.equipo_id) || /repuesto|stock|mercader|insumo|proveedor/.test(plain(row.categoria)) || /repuesto|orden #?\d/.test(plain(row.concepto));
  const SMALL_WORDS = new Set(["del", "las", "los", "local", "gasto", "gastos", "pago", "fijo", "fijos", "mes", "mensual", "para", "por", "con"]);
  function fixedCostOf(row, fixedCosts) {
    const words = plain(row.concepto).split(/[^a-z0-9]+/);
    return (fixedCosts || []).find((cost) => { const key = plain(cost.nombre).split(/[^a-z0-9]+/).find((word) => word.length > 2 && !SMALL_WORDS.has(word)); return key && words.includes(key); }) || null;
  }
  function fixedCostsBetween(fixedCosts, start, end) {
    const monthly = (fixedCosts || []).reduce((sum, x) => sum + (Number(x.importe) || 0), 0); let total = 0;
    for (let month = new Date(start.getFullYear(), start.getMonth(), 1); month < end; month = new Date(month.getFullYear(), month.getMonth() + 1, 1)) {
      const next = new Date(month.getFullYear(), month.getMonth() + 1, 1), days = (from, to) => Math.round((to - from) / 86400000);
      total += monthly * days(Math.max(month, start), Math.min(next, end)) / days(month, next);
    }
    return total;
  }
  const deliveredAt = (order) => order.entregada || order.creada;
  function financeReport({ orders, cash, sales, phones = [], fixedCosts, start, end, rate }) {
    const within = (value) => { const d = new Date(value); return d >= start && d < end; };
    const delivered = orders.filter((x) => x.negocio === "i30" && x.estado === "Entregado" && within(deliveredAt(x)));
    const costed = delivered.filter((x) => x.costos_cargados), uncosted = delivered.filter((x) => !x.costos_cargados);
    const soldItems = sales.filter((x) => x.sucursal === "i30" && within(x.creado));
    const soldPhones = phones.filter((x) => within(x.creado));
    const moves = cash.filter((x) => x.sucursal === "i30" && within(x.creado));
    const income = moves.filter((x) => x.tipo === "Ingreso"), out = moves.filter((x) => x.tipo === "Egreso");
    const parts = out.filter(isPartPurchase), rest = out.filter((x) => !isPartPurchase(x));
    const fixedPaid = rest.filter((x) => fixedCostOf(x, fixedCosts)), otherCosts = rest.filter((x) => !fixedCostOf(x, fixedCosts));
    const pesos = (rows, getter) => toPesos(sumMoney(rows, getter), rate), amountOf = (x) => x.importe;
    const jobsTotal = pesos(costed, (x) => x.total), jobsCost = pesos(costed, (x) => x.costo);
    const salesTotal = pesos(soldItems, (x) => x.total), salesCost = pesos(soldItems, (x) => x.costo_total);
    const phonesTotal = pesos(soldPhones, (x) => x.total), phonesCost = pesos(soldPhones, (x) => x.costo_total);
    const gross = jobsTotal - jobsCost + salesTotal - salesCost + phonesTotal - phonesCost, fixed = fixedCostsBetween(fixedCosts, start, end), others = pesos(otherCosts, amountOf);
    const collected = pesos(income, amountOf), partsPaid = pesos(parts, amountOf), expensesPaid = pesos(rest, amountOf);
    return {
      delivered, costed, uncosted, sales: soldItems, phones: soldPhones, income, parts, expenses: rest, fixedPaid, otherCosts,
      cash: { collected, parts: partsPaid, expenses: expensesPaid, left: collected - partsPaid - expensesPaid },
      profit: { jobsTotal, jobsCost, salesTotal, salesCost, phonesTotal, phonesCost, gross, fixed, others, net: gross - fixed - others },
    };
  }
  function periodRange(mode, offset, now, from, to) {
    const day = (d, n = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n), today = day(now); let start, end, before;
    if (mode === "hoy") { start = day(today, offset); end = day(start, 1); before = day(start, -1); }
    else if (mode === "semana") { start = day(today, -((today.getDay() + 6) % 7) + offset * 7); end = day(start, 7); before = day(start, -7); }
    else if (mode === "rango") { const read = (x) => { const [y, m, d] = String(x).split("-").map(Number); return new Date(y, m - 1, d); }; start = read(from); end = day(read(to), 1); before = day(start, -Math.round((end - start) / 86400000)); }
    else { start = new Date(now.getFullYear(), now.getMonth() + offset, 1); end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1); before = new Date(start.getFullYear(), start.getMonth() - 1, 1); }
    // Si el período no terminó, se compara contra la misma cantidad de días del anterior.
    const current = now >= start && now < end, elapsed = Math.round((day(today, 1) - start) / 86400000);
    const beforeEnd = current ? new Date(Math.min(start, day(before, elapsed))) : start;
    return { start, end, current, before: { start: before, end: beforeEnd } };
  }
  // El mes en curso ya resta los gastos de todo el mes: hasta cubrirlos no es una pérdida, es lo que falta.
  function profitResult(net, monthInProgress) {
    if (!monthInProgress || !Number.isFinite(net)) return { label: "Queda de ganancia", value: net, tone: net < 0 ? "bad" : "" };
    return net < 0 ? { label: "Te falta para cubrir el mes", value: -net, tone: "" } : { label: "Ya te quedan", value: net, tone: "good" };
  }
  function groupProfit(orders, by, rate) {
    const name = { trabajo: (x) => { const types = jobTypes(x.falla); return types.length > 1 ? "Varios trabajos" : JOB_TYPES.find((t) => t.key === types[0])?.label || "Otros"; }, modelo: (x) => clean(x.modelo) || "Sin modelo", tipo: (x) => x.tipo === "Gremio" ? "Gremio" : "Particular", gremio: (x) => clean(x.gremio) || "Sin nombre" }[by];
    const groups = new Map();
    orders.filter((x) => by !== "gremio" || x.tipo === "Gremio").forEach((x) => { const key = plain(name(x)); if (!groups.has(key)) groups.set(key, { name: name(x), rows: [] }); groups.get(key).rows.push(x); });
    return [...groups.values()].map((g) => { const profit = toPesos(sumMoney(g.rows, orderProfit), rate); return { ...g, count: g.rows.length, profit, average: profit / g.rows.length }; }).sort((a, b) => b.profit - a.profit || b.count - a.count);
  }
  // Deuda real: equipo ya entregado y sin pagar. Lo que sigue en el taller se cobra al retirar y va aparte.
  function debtors(orders) {
    const groups = new Map(), owing = orders.filter((x) => x.negocio === "i30" && balance(x) > 0);
    owing.filter((x) => x.estado === "Entregado").forEach((x) => {
      const person = clean(x.tipo === "Gremio" ? x.gremio || x.cliente : x.clientes?.nombre || x.cliente) || "Sin nombre", key = x.tipo !== "Gremio" && x.cliente_id ? `c${x.cliente_id}` : `${x.tipo === "Gremio" ? "g" : "p"}${plain(person)}`;
      if (!groups.has(key)) groups.set(key, { key, name: person, guild: x.tipo === "Gremio", rows: [], since: deliveredAt(x) });
      const g = groups.get(key); g.rows.push(x); if (new Date(deliveredAt(x)) < new Date(g.since)) g.since = deliveredAt(x);
    });
    return { people: [...groups.values()].map((g) => ({ ...g, owed: sumMoney(g.rows, balance) })).sort((a, b) => new Date(a.since) - new Date(b.since)), inShop: owing.filter((x) => x.estado !== "Entregado") };
  }
  // ---- Uso diario ----
  // Busca en todo a la vez. Con solo números compara contra orden, teléfono e IMEI sin importar cómo estén escritos.
  function searchAll(orders, clients, query) {
    const text = plain(query).replace(/#/g, " ").trim(), digits = text.replace(/\D/g, ""), onlyDigits = Boolean(digits) && !/[^\d\s()+.-]/.test(text);
    if (text.replace(/\s/g, "").length < 2 && !onlyDigits) return { orders: [], clients: [] };
    const words = text.split(/\s+/).filter(Boolean);
    const byDigits = (row) => onlyDigits && digits.length >= 4 && [row.telefono, row.clientes?.telefono, row.imei].some((x) => normalizedPhone(x).includes(digits));
    const byWords = (values) => { const all = plain(values.filter(Boolean).join(" ")); return words.every((word) => all.includes(word)); };
    const isId = (x) => onlyDigits && String(x.id) === digits;
    return {
      orders: orders.filter((x) => x.negocio === "i30" && (isId(x) || byDigits(x) || byWords([x.cliente, x.clientes?.nombre, x.gremio, x.marca, x.modelo, x.falla, x.imei])))
        .sort((a, b) => isId(b) - isId(a) || Number(b.id) - Number(a.id)),
      clients: clients.filter((x) => byDigits(x) || byWords([x.nombre, x.email])),
    };
  }
  // Último día con garantía, o null si no corresponde.
  function warrantyEnd(order) {
    const days = order.garantia_dias == null ? 30 : Number(order.garantia_dias);
    if (order.estado !== "Entregado" || !order.entregada || !(days > 0)) return null;
    const from = new Date(order.entregada); return new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  }
  function customerSummary(orders, now) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), valid = orders.filter((x) => x.negocio === "i30" && !x.borrada), devices = new Map();
    valid.forEach((x) => { const key = clean(x.imei) ? `i${plain(x.imei)}` : `m${plain(x.modelo)}`; if (!devices.has(key)) devices.set(key, { model: clean(x.modelo) || "Equipo", imei: clean(x.imei), orders: [] }); devices.get(key).orders.push(x); });
    return {
      devices: [...devices.values()], spent: sumMoney(valid.filter((x) => !isVoid(x)), paid), owed: sumMoney(valid, balance),
      warranties: valid.map((order) => ({ order, until: warrantyEnd(order) })).filter((x) => x.until && x.until >= today).sort((a, b) => a.until - b.until),
    };
  }
  const oldestFirst = (a, b) => new Date(deliveredAt(a)) - new Date(deliveredAt(b)) || Number(a.id) - Number(b.id);
  function guildAccounts(orders) {
    const groups = new Map();
    orders.filter((x) => x.negocio === "i30" && x.tipo === "Gremio").forEach((x) => {
      const name = clean(x.gremio || x.cliente) || "Sin nombre", key = plain(name).replace(/\s+/g, " ");
      if (!groups.has(key)) groups.set(key, { key, name, rows: [] }); groups.get(key).rows.push(x);
    });
    return [...groups.values()].map((g) => {
      const owing = g.rows.filter((x) => balance(x) > 0).sort(oldestFirst), delivered = owing.filter((x) => x.estado === "Entregado");
      return { ...g, owing, delivered, owed: sumMoney(delivered, balance), inShop: sumMoney(owing.filter((x) => x.estado !== "Entregado"), balance), since: delivered.length ? deliveredAt(delivered[0]) : null };
    }).sort((a, b) => b.delivered.length - a.delivered.length || a.name.localeCompare(b.name, "es"));
  }
  // Un cobro para varios equipos: salda primero el más viejo. Nunca mezcla monedas ni deja plata sin asignar.
  function splitPayment(orders, value) {
    if (!orders.length) throw new Error("Elegí al menos un equipo.");
    if (new Set(orders.map((x) => x.moneda || "ARS")).size > 1) throw new Error("Cobrá los equipos en pesos y en dólares por separado.");
    const cents = (x) => Math.round(amount(x) * 100); let left = cents(value);
    if (!(left > 0)) throw new Error("El pago debe ser mayor que cero.");
    if (left > orders.reduce((sum, x) => sum + cents(balance(x)), 0)) throw new Error("El pago supera lo que deben los equipos elegidos.");
    return [...orders].sort(oldestFirst).map((order) => { const part = Math.min(left, cents(balance(order))); left -= part; return { order, importe: part / 100 }; }).filter((x) => x.importe > 0);
  }
  // Pesos recibidos por una orden en dólares. Si con el redondeo queda un centavo, salda la orden.
  function pesosToUsd(pesos, rate, due) {
    const ars = amount(pesos), price = amount(rate);
    if (!(ars > 0)) throw new Error("Ingresá cuántos pesos recibiste.");
    if (!(price > 0)) throw new Error("Ingresá la cotización que usaste.");
    const usd = Math.round(ars / price * 100) / 100;
    if (!(usd > 0)) throw new Error("El importe es menor a un centavo de dólar.");
    return Math.abs(usd - due) <= 0.0101 ? due : usd;
  }
  // ---- iPhones para vender ----
  // Colores y capacidades de fábrica por modelo, del 11 en adelante. Cada clave es el modelo sin "iPhone" ni espacios.
  const byModel = (rows) => Object.fromEntries(rows.flatMap(([keys, values]) => keys.split(" ").map((key) => [key, values.split(", ")])));
  const PHONE_COLORS = byModel([
    ["11", "Negro, Blanco, Verde, Amarillo, Morado, Rojo"], ["11pro 11promax", "Gris espacial, Plata, Oro, Verde medianoche"],
    ["se2 se2020", "Negro, Blanco, Rojo"], ["se3 se2022", "Medianoche, Blanco estelar, Rojo"],
    ["12 12mini", "Negro, Blanco, Azul, Verde, Morado, Rojo"], ["12pro 12promax", "Grafito, Plata, Oro, Azul pacífico"],
    ["13 13mini", "Medianoche, Blanco estelar, Azul, Rosa, Verde, Rojo"], ["13pro 13promax", "Grafito, Plata, Oro, Azul sierra, Verde alpino"],
    ["14 14plus", "Medianoche, Blanco estelar, Azul, Morado, Amarillo, Rojo"], ["14pro 14promax", "Negro espacial, Plata, Oro, Morado oscuro"],
    ["15 15plus", "Negro, Azul, Verde, Amarillo, Rosa"], ["15pro 15promax", "Titanio negro, Titanio blanco, Titanio azul, Titanio natural"],
    ["16 16plus", "Negro, Blanco, Rosa, Verde azulado, Ultramarino"], ["16pro 16promax", "Titanio negro, Titanio blanco, Titanio natural, Titanio desierto"], ["16e", "Negro, Blanco"],
    ["17", "Negro, Blanco, Azul neblina, Salvia, Lavanda"], ["17pro 17promax", "Plata, Naranja cósmico, Azul profundo"], ["air 17air", "Negro espacial, Blanco nube, Oro claro, Azul cielo"], ["17e", "Negro, Blanco, Rosa"],
    ["18pro 18promax", "Negro, Plata, Glaciar, Borgoña"],
  ]);
  const PHONE_STORAGE = byModel([
    ["11 se2 se2020 se3 se2022 12 12mini", "64 GB, 128 GB, 256 GB"], ["11pro 11promax", "64 GB, 256 GB, 512 GB"],
    ["12pro 12promax 13 13mini 14 14plus 15 15plus 16 16plus 16e", "128 GB, 256 GB, 512 GB"], ["13pro 13promax 14pro 14promax 15pro 16pro", "128 GB, 256 GB, 512 GB, 1 TB"],
    ["15promax 16promax air 17air 17pro", "256 GB, 512 GB, 1 TB"], ["17 17e", "256 GB, 512 GB"], ["17promax 18pro 18promax", "256 GB, 512 GB, 1 TB, 2 TB"],
  ]);
  function factoryOptions(table, model) {
    const key = plain(model).replace(/apple|iphone/g, "").replace(/\b(\d+) ?gb\b/g, "").replace(/[^a-z0-9]/g, "").replace(/^i(?=\d)/, "").replace(/^(\d{2})pm$/, "$1promax").replace(/^(\d{2})p$/, "$1pro");
    return Object.hasOwn(table, key) ? table[key] : [];
  }
  const phoneColors = (model) => factoryOptions(PHONE_COLORS, model), phoneStorage = (model) => factoryOptions(PHONE_STORAGE, model);
  const phoneName = (x) => [x.modelo, x.capacidad, x.color].map(clean).filter(Boolean).join(" ");
  // La venta con la misma forma que una orden entregada: así saldo, deuda y garantía usan una sola regla. El equipo tomado cuenta como pago.
  function phoneSale(x) {
    const currency = x.venta_moneda || "ARS", rate = Number(x.venta_cotizacion), cost = Number(x.costo) || 0, taken = Number(x.tomado_valor) || 0;
    const converted = (x.costo_moneda || "ARS") === currency ? cost : currency === "USD" ? cost / rate : cost * rate;
    return { phone: true, id: x.id, negocio: "i30", tipo: "Particular", estado: "Entregado", modelo: clean(x.modelo), imei: x.imei, concepto: phoneName(x), cliente: x.cliente, cliente_id: x.cliente_id, telefono: x.telefono, creada: x.vendido, creado: x.vendido, entregada: x.vendido,
      moneda: currency, total: Number(x.venta_precio) || 0, costo_total: Math.round(converted * 100) / 100, garantia_dias: x.garantia_dias, garantia_condiciones: x.garantia_condiciones, pagos: [...(taken ? [{ importe: taken }] : []), ...(x.equipo_pagos || [])] };
  }
  function validatePhone(input) {
    const modelo = clean(input.modelo), number = (value, label) => { const n = clean(value) === "" ? NaN : Number(value); if (!Number.isFinite(n) || n < 0) throw new Error(`Ingresá ${label}.`); return Math.round(n * 100) / 100; };
    if (!modelo) throw new Error("Ingresá el modelo.");
    const bateria = clean(input.bateria); if (bateria && !(Number.isInteger(Number(bateria)) && Number(bateria) >= 1 && Number(bateria) <= 100)) throw new Error("La batería va de 1 a 100.");
    const imei = clean(input.imei); if (imei.length > 40) throw new Error("El IMEI es demasiado largo.");
    return { modelo, capacidad: clean(input.capacidad), color: clean(input.color), condicion: input.condicion === "Nuevo" ? "Nuevo" : "Usado", bateria, imei, detalles: clean(input.detalles), notas: clean(input.notas),
      costo: number(input.costo, "cuánto te costó"), costo_moneda: input.costo_moneda === "ARS" ? "ARS" : "USD", precio: number(input.precio, "el precio de venta"), precio_moneda: input.precio_moneda === "ARS" ? "ARS" : "USD" };
  }
  // Cuánto descuenta de la venta lo que se cobró. Si con el redondeo queda un resto mínimo, salda la venta.
  function phonePayment({ cobrado, moneda, cotizacion, medio }, saleCurrency, due) {
    const received = amount(cobrado), rate = amount(cotizacion); if (!(received > 0)) throw new Error("Ingresá cuánto cobraste.");
    if (!PAYMENT_METHODS.includes(medio)) throw new Error("Elegí un medio de pago válido.");
    let importe = received; if (moneda !== saleCurrency) { if (!(rate > 0)) throw new Error("Ingresá la cotización que usaste."); if (saleCurrency === "USD") importe = pesosToUsd(received, rate, due); else { importe = Math.round(received * rate * 100) / 100; if (Math.abs(importe - due) <= rate * 0.0101) importe = due; } }
    if (importe > due + 0.0001) throw new Error("El cobro supera lo que falta pagar.");
    return { importe, cobrado: received, cobrado_moneda: moneda, cotizacion: moneda === saleCurrency ? null : rate, medio };
  }
  function searchPhones(phones, query) {
    const words = plain(query).split(/\s+/).filter(Boolean), digits = plain(query).replace(/\D/g, ""); if (words.join("").length < 2) return [];
    const numeric = digits.length >= 4 && !/[^\d\s()+.-]/.test(plain(query));
    return phones.filter((x) => { const all = plain([phoneName(x), x.imei, x.cliente].filter(Boolean).join(" ")); return words.every((word) => all.includes(word)) || numeric && [x.telefono, x.imei].some((v) => normalizedPhone(v).includes(digits)); });
  }
  // Lista para mandar a clientes: nunca incluye costo, IMEI ni notas internas.
  function phoneListText(phones, format) {
    return phones.map((x) => [`📱 *${phoneName(x)}*`, [x.condicion, x.bateria ? `batería ${x.bateria}%` : ""].filter(Boolean).join(" · "), clean(x.detalles), `Precio: *${format(x.precio, x.precio_moneda)}*`].filter(Boolean).join("\n")).join("\n\n──────────\n\n");
  }
  // ---- Presupuestos de iPhones ----
  const quoteDue = (x) => Math.round(((Number(x.precio) || 0) - (Number(x.toma_valor) || 0)) * 100) / 100;
  const quoteTaken = (x) => ({ modelo: x.toma_modelo, capacidad: x.toma_capacidad, color: x.toma_color });
  function validateQuote(input, rate, now = new Date()) {
    const row = validatePhone({ ...input, costo: clean(input.costo) || 0, precio: clean(input.precio) || 0, precio_moneda: input.moneda }), text = (value) => clean(value) || null, number = (value) => value === "" ? null : Number(value);
    if (!(row.precio > 0)) throw new Error("Ingresá el precio para el cliente.");
    const taken = input.toma ? validatePhone({ modelo: clean(input.toma_modelo) || " ", capacidad: input.toma_capacidad, color: input.toma_color, bateria: input.toma_bateria, detalles: input.toma_detalles, costo: clean(input.toma_valor) || 0, precio: 0 }) : null;
    if (taken && !(taken.costo > 0)) throw new Error("Ingresá en cuánto tomás el equipo.");
    if (taken && taken.costo > row.precio) throw new Error("El equipo que tomás no puede valer más que el que vendés.");
    const sena = clean(input.sena) === "" ? null : Number(input.sena), due = row.precio - (taken?.costo || 0);
    if (sena !== null && !(sena >= 0)) throw new Error("Revisá la seña."); if (sena > due) throw new Error("La seña no puede superar la diferencia a pagar.");
    return { cliente: text(input.cliente), telefono: text(input.telefono), modelo: row.modelo, capacidad: text(row.capacidad), color: text(row.color), condicion: row.condicion, bateria: number(row.bateria), detalles: text(row.detalles), notas: text(row.notas),
      costo: clean(input.costo) === "" ? null : row.costo, precio: row.precio, moneda: row.precio_moneda, cotizacion: Number(rate) > 0 ? Number(rate) : null, garantia_dias: input.garantia_dias === "Sin garantía" ? 0 : Number(input.garantia_dias) || 0, sena: sena || null,
      toma_modelo: text(taken?.modelo), toma_capacidad: text(taken?.capacidad), toma_color: text(taken?.color), toma_bateria: number(taken?.bateria || ""), toma_detalles: text(taken?.detalles), toma_valor: taken?.costo || 0,
      vence: new Date(now.getTime() + (Number(input.horas) || 24) * 36e5).toISOString() };
  }
  // La venta guarda la clave del presupuesto: si se anula, el presupuesto vuelve a quedar abierto.
  function quoteState(x, phones, now = new Date()) { return (phones || []).some((y) => y.vendido && y.clave_venta && y.clave_venta === x.clave) ? "Vendido" : new Date(x.vence) < now ? "Vencido" : "Vigente"; }
  const quotePesos = (x, value) => x.moneda === "USD" && Number(x.cotizacion) > 0 ? Math.round(value * Number(x.cotizacion)) : null;
  const QUOTE_TERMS = "Sujeto a disponibilidad.", QUOTE_TAKEN_TERMS = "El valor de tu equipo se confirma cuando lo revisamos.";
  // Mensaje para el cliente: nunca incluye costo, ganancia ni notas internas.
  function quoteText(x, { shop, format, date }) {
    const name = clean(x.cliente).split(/\s+/)[0], due = quoteDue(x), taken = Number(x.toma_valor) > 0, pesos = quotePesos(x, due), money = (value) => format(value, x.moneda);
    const specs = (battery, detail) => [battery ? `batería ${battery}%` : "", clean(detail)].filter(Boolean).join(" · ");
    return [`*Presupuesto · ${shop}*`, name ? `Hola ${name}, te paso el detalle:` : "",
      [`📱 *${phoneName(x)}*`, [x.condicion, specs(x.bateria, x.detalles)].filter(Boolean).join(" · "), Number(x.garantia_dias) ? `Garantía: ${Number(x.garantia_dias)} días` : "", `Precio: *${money(x.precio)}*`].filter(Boolean).join("\n"),
      taken ? [`🔄 Tu *${phoneName(quoteTaken(x))}*`, specs(x.toma_bateria, x.toma_detalles), `Te lo tomamos en: *${money(x.toma_valor)}*`].filter(Boolean).join("\n") : "",
      [`💵 *${taken ? "Diferencia a pagar" : "Total"}: ${money(due)}*`, pesos ? `En pesos, hoy: ${format(pesos, "ARS")} (dólar a ${format(x.cotizacion, "ARS")}). Se ajusta al dólar del día en que pagues.` : ""].filter(Boolean).join("\n"),
      Number(x.sena) > 0 ? `🔒 Lo reservás con una seña de ${money(x.sena)}.` : "", `⏳ Válido hasta el *${date(x.vence)}*. ${QUOTE_TERMS}${taken ? ` ${QUOTE_TAKEN_TERMS}` : ""}`].filter(Boolean).join("\n\n");
  }
  // ---- Restaurar un respaldo ----
  // Solo se agrega lo que falta. Cada elemento arrastra lo suyo: una orden vuelve con sus pagos, repuestos, historial y Caja.
  const RESTORE_CHILDREN = { ordenes: [["pagos", "orden_id"], ["caja_movimientos", "orden_id"], ["orden_repuestos", "orden_id"], ["orden_historial", "orden_id"], ["reclamos_garantia", "orden_id"]], pagos: [["caja_movimientos", "pago_id"]], ventas: [["venta_items", "venta_id"], ["caja_movimientos", "venta_id"]], equipos: [["equipo_pagos", "equipo_id"], ["caja_movimientos", "equipo_id"], ["equipos", "recibido_en"]], stock_items: [["stock_movimientos", "item_id"]] };
  const RESTORE_LINKS = { ordenes: { cliente_id: "clientes" }, equipos: { cliente_id: "clientes", recibido_en: "equipos" }, pagos: { orden_id: "ordenes" }, caja_movimientos: { orden_id: "ordenes", pago_id: "pagos", venta_id: "ventas", equipo_id: "equipos" }, venta_items: { venta_id: "ventas", item_id: "stock_items" }, stock_movimientos: { item_id: "stock_items" }, orden_repuestos: { orden_id: "ordenes", item_id: "stock_items", caja_id: "caja_movimientos" }, orden_historial: { orden_id: "ordenes" }, reclamos_garantia: { orden_id: "ordenes" }, equipo_pagos: { equipo_id: "equipos" } };
  const without = (row, key) => { const copy = { ...row }; delete copy[key]; return copy; };
  function restoreTables(saved) {
    const orders = [...(saved.orders || []), ...(saved.trash || [])], sales = saved.sales || [];
    const rows = { clientes: saved.clients, stock_items: saved.stockItems, precios: saved.prices, ordenes: orders.map((x) => without(x, "pagos")), ventas: sales.map((x) => without(x, "venta_items")), equipos: saved.phones, pagos: orders.flatMap((x) => x.pagos || []), caja_movimientos: saved.cash, venta_items: sales.flatMap((x) => x.venta_items || []), stock_movimientos: saved.stockMoves, orden_repuestos: saved.orderParts, orden_historial: saved.orderHistory, reclamos_garantia: saved.claims, equipo_pagos: saved.phonePayments };
    return Object.fromEntries(Object.entries(rows).map(([name, list]) => [name, new Map((list || []).map((x) => [String(x.id), x]))]));
  }
  function readBackup(text) {
    let file; try { file = JSON.parse(text); } catch { throw new Error("Este archivo no es un respaldo de Gestion30 o está dañado."); }
    const saved = file?.data, lists = ["clients", "orders", "prices", "trash", "cash", "stockItems", "sales", "claims"];
    if (file?.app !== "Gestion30" || !saved || lists.some((key) => !Array.isArray(saved[key])) || [...saved.orders, ...saved.trash].some((x) => !Array.isArray(x.pagos))) throw new Error("Este archivo no es un respaldo completo de Gestion30.");
    return file;
  }
  function restorePlan(saved, current) {
    const old = restoreTables(saved), now = restoreTables(current), when = (x) => x.creada || x.creado, missing = (table) => [...old[table].values()].filter((x) => !now[table].has(String(x.id)));
    // El mismo número con otra fecha de creación es otro registro: el archivo es de otra base.
    const clash = Object.keys(old).some((table) => [...old[table]].some(([id, x]) => { const y = now[table].get(id); return y && when(x) && when(y) && new Date(when(x)).getTime() !== new Date(when(y)).getTime(); }));
    const gone = (table, id) => id != null && old[table].has(String(id)) && !now[table].has(String(id)), E30 = (x) => (x.negocio || x.sucursal) === "E30", unit = (table, x) => ({ table, id: String(x.id), row: x });
    const orders = missing("ordenes"), cash = missing("caja_movimientos"), sales = missing("ventas"), parts = new Set([...old.orden_repuestos.values()].map((x) => String(x.caja_id)));
    // El gasto de un repuesto vuelve solo junto con su orden: si se sacó de una orden que sigue cargada, no se ofrece suelto.
    const loose = cash.filter((x) => !x.orden_id && !x.pago_id && !x.venta_id && !x.equipo_id && !parts.has(String(x.id)));
    const currentOrders = new Map([...(current.orders || []), ...(current.trash || [])].map((x) => [String(x.id), x])), payments = missing("pagos").filter((x) => now.ordenes.has(String(x.orden_id)));
    // Un pago borrado solo se ofrece si entra en el saldo actual: si ya lo volviste a cargar, no entra.
    const payable = payments.filter((x) => Number(x.importe) <= balance(currentOrders.get(String(x.orden_id))) + 0.0001);
    const groups = [
      ["clientes", "Clientes", missing("clientes")], ["ordenes", "Órdenes", orders.filter((x) => !E30(x))], ["equipos", "iPhones para vender", missing("equipos").filter((x) => !x.borrado)], ["ventas", "Ventas", sales.filter((x) => !E30(x))],
      ["stock_items", "Artículos de stock", missing("stock_items")], ["precios", "Precios", missing("precios")], ["reclamos_garantia", "Reclamos de garantía", missing("reclamos_garantia").filter((x) => now.ordenes.has(String(x.orden_id)))], ["caja_movimientos", "Movimientos de Caja", loose.filter((x) => !E30(x))],
    ].map(([key, label, rows]) => ({ key, label, checked: true, units: rows.map((x) => unit(key, x)) }));
    groups.push({ key: "historial", label: "Historial anterior", plain: true, checked: true, units: [...orders.filter(E30).map((x) => unit("ordenes", x)), ...sales.filter(E30).map((x) => unit("ventas", x)), ...loose.filter(E30).map((x) => unit("caja_movimientos", x))] });
    groups.push({ key: "pagos", label: "Pagos borrados de órdenes que siguen cargadas", checked: false, units: payable.map((x) => unit("pagos", x)) });
    const orphan = (table, link, parent) => missing(table).filter((x) => x[link] != null && !gone(parent, x[link])).length;
    const skipped = payments.length - payable.length + orphan("orden_repuestos", "orden_id", "ordenes") + orphan("equipo_pagos", "equipo_id", "equipos") + cash.filter((x) => [["pago_id", "pagos"], ["venta_id", "ventas"]].some(([link, parent]) => x[link] != null && now[parent].has(String(x[link])))).length;
    return { old, now, clash, groups: groups.filter((x) => x.units.length), skipped, settings: Object.keys(saved.settings || {}).some((key) => JSON.stringify(saved.settings[key]) !== JSON.stringify(current.settings?.[key])) ? saved.settings : null };
  }
  function restorePayload({ old, now }, units) {
    const added = new Map(), rows = {}, links = {};
    const add = (table, id) => {
      const key = `${table}:${id}`, source = old[table].get(String(id)); if (added.has(key) || now[table].has(String(id)) || !source) return;
      const row = { ...source }; added.set(key, row); (rows[table] ||= []).push(row);
      Object.entries(RESTORE_LINKS[table] || {}).forEach(([link, parent]) => { if (row[link] == null) return; add(parent, row[link]); if (!added.has(`${parent}:${row[link]}`) && !now[parent].has(String(row[link]))) row[link] = null; });
      (RESTORE_CHILDREN[table] || []).forEach(([child, link]) => old[child].forEach((x) => { if (x[link] != null && String(x[link]) === String(id)) add(child, x.id); }));
    };
    units.forEach((x) => add(x.table, x.id));
    // Lo que sigue cargado pero perdió su orden, cliente o pago se vuelve a unir a lo restaurado.
    Object.entries(RESTORE_LINKS).forEach(([table, fields]) => now[table].forEach((current, id) => {
      const source = old[table].get(id), fix = source ? Object.entries(fields).filter(([link, parent]) => current[link] == null && source[link] != null && added.has(`${parent}:${source[link]}`)).map(([link]) => [link, source[link]]) : [];
      if (fix.length) (links[table] ||= []).push({ id: source.id, ...Object.fromEntries(fix) });
    }));
    return { rows, links };
  }
  function searchText(row) { return [row.id, row.nombre, row.cliente, row.telefono, row.modelo, row.falla, row.gremio].filter(Boolean).join(" ").toLocaleLowerCase("es-AR"); }
  return { BRANCHES, ORDER_STATES, PAYMENT_METHODS, validateClient, validateOrder, validatePayment, paid, balance, isVoid, mergeSettings, isUncertain, findSavedPayment, MESSAGE_VARIABLES, DEFAULT_MESSAGES, unknownVariables, fillMessage, JOB_TYPES, jobTypes, warrantyFor, sumMoney, toPesos, orderProfit, isPartPurchase, fixedCostOf, fixedCostsBetween, financeReport, periodRange, profitResult, groupProfit, debtors, deliveredAt, searchAll, warrantyEnd, customerSummary, guildAccounts, splitPayment, pesosToUsd, phoneColors, phoneStorage, phoneName, phoneSale, validatePhone, phonePayment, searchPhones, phoneListText, quoteDue, quoteTaken, quotePesos, quoteText, quoteState, validateQuote, QUOTE_TERMS, QUOTE_TAKEN_TERMS, readBackup, restorePlan, restorePayload, searchText, normalizedPhone };
});

