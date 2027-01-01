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
  const isPartPurchase = (row) => Boolean(row.orden_id) || /repuesto|stock|mercader|insumo|proveedor/.test(plain(row.categoria)) || /repuesto|orden #?\d/.test(plain(row.concepto));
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
  function financeReport({ orders, cash, sales, fixedCosts, start, end, rate }) {
    const within = (value) => { const d = new Date(value); return d >= start && d < end; };
    const delivered = orders.filter((x) => x.negocio === "i30" && x.estado === "Entregado" && within(deliveredAt(x)));
    const costed = delivered.filter((x) => x.costos_cargados), uncosted = delivered.filter((x) => !x.costos_cargados);
    const soldItems = sales.filter((x) => x.sucursal === "i30" && within(x.creado));
    const moves = cash.filter((x) => x.sucursal === "i30" && within(x.creado));
    const income = moves.filter((x) => x.tipo === "Ingreso"), out = moves.filter((x) => x.tipo === "Egreso");
    const parts = out.filter(isPartPurchase), rest = out.filter((x) => !isPartPurchase(x));
    const fixedPaid = rest.filter((x) => fixedCostOf(x, fixedCosts)), otherCosts = rest.filter((x) => !fixedCostOf(x, fixedCosts));
    const pesos = (rows, getter) => toPesos(sumMoney(rows, getter), rate), amountOf = (x) => x.importe;
    const jobsTotal = pesos(costed, (x) => x.total), jobsCost = pesos(costed, (x) => x.costo);
    const salesTotal = pesos(soldItems, (x) => x.total), salesCost = pesos(soldItems, (x) => x.costo_total);
    const gross = jobsTotal - jobsCost + salesTotal - salesCost, fixed = fixedCostsBetween(fixedCosts, start, end), others = pesos(otherCosts, amountOf);
    const collected = pesos(income, amountOf), partsPaid = pesos(parts, amountOf), expensesPaid = pesos(rest, amountOf);
    return {
      delivered, costed, uncosted, sales: soldItems, income, parts, expenses: rest, fixedPaid, otherCosts,
      cash: { collected, parts: partsPaid, expenses: expensesPaid, left: collected - partsPaid - expensesPaid },
      profit: { jobsTotal, jobsCost, salesTotal, salesCost, gross, fixed, others, net: gross - fixed - others },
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
  function searchText(row) { return [row.id, row.nombre, row.cliente, row.telefono, row.modelo, row.falla, row.gremio].filter(Boolean).join(" ").toLocaleLowerCase("es-AR"); }
  return { BRANCHES, ORDER_STATES, PAYMENT_METHODS, validateClient, validateOrder, validatePayment, paid, balance, isVoid, mergeSettings, isUncertain, findSavedPayment, MESSAGE_VARIABLES, DEFAULT_MESSAGES, unknownVariables, fillMessage, JOB_TYPES, jobTypes, warrantyFor, sumMoney, toPesos, orderProfit, isPartPurchase, fixedCostOf, fixedCostsBetween, financeReport, periodRange, groupProfit, debtors, deliveredAt, searchText, normalizedPhone };
});

