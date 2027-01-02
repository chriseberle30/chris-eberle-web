(() => {
  "use strict";

  // Esta app de esta rama apunta solo al proyecto aislado de pruebas.
  const SUPABASE_URL = "https://zpuwfzdxyvltrtkikvsu.supabase.co";
  const SUPABASE_KEY = "sb_publishable_F8lLX0s3FyLShFW2ceB9Tw_yyJRRZ5K";
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  const Rules = window.E30Gestion;
  const DEFAULT_WARRANTY_TERMS = "La garantía cubre el trabajo realizado y el repuesto instalado. No cubre golpes, humedad ni manipulación de terceros.";
  const CLIENT_ORIGINS = ["Sin indicar", "Google", "Instagram", "Vidriera", "Recomendado", "Ya era cliente", "Otro"];
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const money = (value) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(Number(value) || 0);
  const orderMoney = (value, orderOrCurrency) => (typeof orderOrCurrency === "string" ? orderOrCurrency : orderOrCurrency?.moneda) === "USD" ? formatUSD(value) : money(value);
  const currencySums = (rows, getter) => rows.reduce((sum, row) => { const value = Number(getter(row)) || 0; if ((row?.moneda || "ARS") === "USD") sum.usd += value; else sum.ars += value; return sum; }, { ars: 0, usd: 0 });
  // Caja: pesos y dólares se muestran por separado, nunca sumados.
  const formatCashSums = (sums) => sums.usd ? `${money(sums.ars)} · ${formatUSD(sums.usd)}` : money(sums.ars);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const date = (value) => value ? new Date(value).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short", hour12: false }) : "—";
  const ICONS = {
    chat: "M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20.5l1.6-5.2A8.5 8.5 0 1 1 21 11.5z",
    send: "M21 3 10 14M21 3l-7 18-4-7-7-4z",
    edit: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4",
    part: "M12 3 3.5 7.5v9L12 21l8.5-4.5v-9zM3.5 7.5 12 12l8.5-4.5M12 12v9",
    cost: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
    print: "M7 9V3h10v6M7 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-3M7 14h10v7H7z",
    done: "M7 9V3h10v6M7 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-3M9 17l2 2 4-4",
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  const stateClass = (state) => ({ "Listo":"ready", "En reparación":"repair", "Esperando repuesto":"waiting", "Pendiente":"delayed", "Recibido":"received", "Entregado":"closed", "No reparable":"unrepairable", "Cancelado":"closed" }[state] || "");
  const data = { clients: [], orders: [], prices: [], trash: [], cash: [], stockItems: [], sales: [], claims: [], phones: [], phonesOn: false, quotes: [], quotesOn: false, view: "inicio", ready: new Set(), failed: new Set(), busy: false, queryTimer: null, settings: {} };

  function notice(message, error = false) {
    const box = $("#notice"), modal = $("#modal");
    // Con una ventana abierta, un aviso suelto queda tapado: el error va adentro, al lado de los botones.
    if (error && modal.open) { const inside = $("#modal-error"); inside.textContent = message; inside.hidden = false; box.hidden = true; return; }
    (modal.open ? modal : document.body).append(box); box.textContent = message; box.classList.toggle("error", error); box.hidden = false;
    clearTimeout(notice.timer); notice.timer = setTimeout(() => { box.hidden = true; }, error ? 6500 : 3200);
  }
  function setConnected(value, label) {
    $("#connection-label").textContent = label;
    $(".connection-dot").className = `connection-dot ${value}`;
  }
  function showLogin(error = "") {
    $("#loading-screen").hidden = true; $("#app").hidden = true; $("#login-screen").hidden = false;
    $("#login-error").textContent = error;
  }
  function showApp(session) {
    $("#loading-screen").hidden = true; $("#login-screen").hidden = true; $("#app").hidden = false;
    $("#user-label").textContent = session?.user?.email || "Sesión activa";
  }
  function openModal(title, eyebrow, body, actions) {
    $("#modal-title").textContent = title; $("#modal-eyebrow").textContent = eyebrow;
    $("#modal-body").innerHTML = body; $("#modal-actions").innerHTML = actions;
    $("#modal-error").hidden = true; data.modalDirty = false; data.attempt = null;
    const modal = $("#modal"); if (!modal.open) modal.showModal();
  }
  function closeModal() { const modal = $("#modal"); data.modalDirty = false; if (modal.open) modal.close(); }
  // Cierre pedido por la persona (X, Cancelar, tocar afuera o Escape): no se pierde lo escrito sin avisar.
  function dismissModal() {
    if (data.busy) return;
    if (data.modalDirty && !window.confirm("Hay datos sin guardar. ¿Cerrar y perderlos?")) return;
    closeModal();
  }
  function formField(label, name, value = "", type = "text", extra = "") {
    return `<div class="field ${extra}"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}"></div>`;
  }
  function selectField(label, name, options, selected, extra = "") {
    return `<div class="field ${extra}"><label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${options.map((value) => `<option ${value === selected ? "selected" : ""}>${esc(value)}</option>`).join("")}</select></div>`;
  }
  function actionButtons(cancel = "Cancelar", save = "Guardar") {
    return `<button class="button" type="button" data-close>${cancel}</button><button class="button primary" type="submit">${save}</button>`;
  }

  // Trae todas las páginas: con un tope fijo, los totales quedaban cortos sin avisar.
  async function fetchPages(build, size = 500) {
    const rows = new Map();
    for (let from = 0; ; from += size) {
      const { data: page, error } = await build().range(from, from + size - 1);
      if (error) return { data: null, error };
      (page || []).forEach((row) => rows.set(String(row.id), row));
      if ((page || []).length < size) return { data: [...rows.values()], error: null };
    }
  }
  async function loadOrders({ trash = false, search = "" } = {}) {
    const { data: rows, error } = await fetchPages(() => ordersQuery(trash, search));
    if (error) throw error;
    return rows || [];
  }
  function ordersQuery(trash, search) {
    let query = sb.from("ordenes").select("*,pagos(id,importe,medio,creado),clientes(id,nombre,telefono)").order("id", { ascending: false });
    query = trash ? query.not("borrada", "is", null) : query.is("borrada", null);
    query = query.eq("negocio", "i30");
    const idSearch = search.trim();
    const words = idSearch.split(/\s+/).filter(Boolean).slice(0, 4);
    for (const word of words) {
      const safe = word.replace(/[(),.*%_]/g, " ").trim(); if (!safe) continue;
      const idClause = /^\d+$/.test(safe) ? `id.eq.${Number(safe)},` : "";
      query = query.or(`${idClause}cliente.ilike.%${safe}%,telefono.ilike.%${safe}%,modelo.ilike.%${safe}%,falla.ilike.%${safe}%,gremio.ilike.%${safe}%,imei.ilike.%${safe}%`);
    }
    return query;
  }
  // La búsqueda solo cambia lo que se lista; data.orders conserva todas las órdenes para totales, inicio y respaldo.
  async function showOrders() {
    const search = $("#order-search").value.trim();
    const request = showOrders.request = (showOrders.request || 0) + 1;
    const rows = await loadOrders({ search });
    if (request !== showOrders.request) return;
    if (search) {
      const byId = new Map(data.orders.map((order) => [String(order.id), order]));
      rows.forEach((order) => byId.set(String(order.id), order));
      data.orders = [...byId.values()].sort((a, b) => Number(b.id) - Number(a.id));
      data.orderRows = rows;
    } else { data.orders = rows; data.orderRows = null; }
    renderOrders(); renderStats();
  }
  // Distingue "no hay nada" de "todavía no llegó" y de "falló": nunca muestra un cero que no es real.
  const TABLE_NAMES = { orders: "las órdenes", clients: "los clientes", prices: "los precios", trash: "la papelera", cash: "la caja", stockItems: "el stock", sales: "las ventas", claims: "las garantías", phones: "los iPhones", quotes: "los presupuestos" };
  const known = (...keys) => keys.every((key) => data.ready.has(key));
  function emptyState(keys, text) {
    const pending = [].concat(keys).filter((key) => !data.ready.has(key));
    if (!pending.length) return `<div class="empty-state">${text}</div>`;
    const failed = pending.filter((key) => data.failed.has(key));
    return failed.length ? `<div class="empty-state is-error">No pudimos cargar ${failed.map((key) => TABLE_NAMES[key]).join(" ni ")}.<br><button class="button" type="button" data-retry>Reintentar</button></div>` : '<div class="empty-state">Cargando…</div>';
  }
  async function refresh() {
    try {
      refresh.last = Date.now(); setConnected("", "Actualizando…");
      const fromTable = async (query) => { const { data: rows, error } = await query; if (error) throw error; return rows; };
      const sources = {
        orders: loadOrders(),
        clients: fromTable(fetchPages(() => sb.from("clientes").select("id,nombre,telefono,email,notas,creada,actualizada").order("nombre").order("id"))),
        prices: fromTable(fetchPages(() => sb.from("precios").select("id,marca,modelo,servicio,precio,precio_usd,activo").order("modelo").order("id"))),
        trash: loadOrders({ trash: true }),
        cash: fromTable(fetchPages(() => sb.from("caja_movimientos").select("*").eq("sucursal","i30").order("creado",{ascending:false}).order("id",{ascending:false}))),
        stockItems: fromTable(fetchPages(() => sb.from("stock_items").select("*").order("nombre").order("id"))),
        sales: fromTable(fetchPages(() => sb.from("ventas").select("*,venta_items(*)").eq("sucursal","i30").order("creado",{ascending:false}).order("id",{ascending:false}))),
        phones: loadPhones(), quotes: loadQuotes(),
        claims: fromTable(fetchPages(() => sb.from("reclamos_garantia").select("*,ordenes(id,modelo,cliente,gremio,negocio,garantia_dias)").order("creado",{ascending:false}).order("id",{ascending:false}))),
      };
      // Cada listado se carga por separado: si uno falla, los demás siguen andando.
      const failures = (await Promise.all(Object.entries(sources).map(async ([key, job]) => {
        try { data[key] = await job; data.ready.add(key); data.failed.delete(key); return null; } catch (error) { data.failed.add(key); return { key, error }; }
      }))).filter(Boolean);
      if (!failures.some((x) => x.key === "orders")) data.orderRows = null;
      setConnected(failures.length ? "bad" : "ok", failures.length ? "Carga incompleta" : "Conectado"); renderCurrent(); renderStats(); renderHomePriceSearch($("#home-price-search")?.value || ""); updateBackupStatus(); renderDashboard(); renderCash(); renderStock($("#stock-search").value); renderSales(); renderPhones(); renderClaims(); renderReports();
      if (failures.length) notice(`No se pudieron cargar ${failures.map((x) => TABLE_NAMES[x.key]).join(", ")}. ${failures.every((x) => data.ready.has(x.key)) ? "Estás viendo lo último que había cargado." : "Revisá internet y volvé a intentar."}`, true);
      if ($("#order-search").value.trim()) await showOrders();
    } catch (error) {
      setConnected("bad", "Sin conexión");
      const message = `No se pudieron cargar los datos: ${error.message || error}`;
      notice(message, true);
    }
  }
  function formatBlue(value) {
    return new Intl.NumberFormat("es-AR", { style:"currency", currency:"ARS", maximumFractionDigits:0 }).format(Number(value));
  }
  function getBlueRate() {
    if (data.settings.rateSource === "manual") return Number(data.settings.manualRate) || 0;
    try { return Number(JSON.parse(localStorage.getItem("e30_blue_quote") || "{}").venta) || 0; } catch (_) { return 0; }
  }
  function formatUSD(value) { return "US$ " + new Intl.NumberFormat("es-AR", { minimumFractionDigits:2, maximumFractionDigits:2 }).format(Number(value) || 0); }
  function getPriceUsd(price) { const raw=price?.precio_usd; if(raw!==null&&raw!==undefined&&raw!==""&&Number.isFinite(Number(raw))&&Number(raw)>=0) return Number(raw); const rate=getBlueRate(); return rate>0?(Number(price?.precio)||0)/rate:0; }
  function formatPriceDisplay(price) { const ars=money(getPriceArs(price)), usd=formatUSD(getPriceUsd(price)); return data.settings.currencyMode === "ARS" ? {main:ars,secondary:usd} : {main:usd,secondary:ars}; }
  function getPriceArs(price) { const raw=price?.precio_usd; const rate=getBlueRate(); return raw!==null&&raw!==undefined&&raw!==""&&Number.isFinite(Number(raw))&&rate>0?Math.round(Number(raw)*rate):(Number(price?.precio)||0); }
  function renderBlueQuote(quote, stale = false) {
    if (!quote || !Number(quote.compra) || !Number(quote.venta)) return;
    $("#home-blue-sell").textContent = formatBlue(quote.venta);
    updateBlueConversion(); renderRateSource();
    const updated = quote.fechaActualizacion ? new Date(quote.fechaActualizacion) : null;
    if (!stale) $(".home-blue-card").classList.remove("is-stale");
    $("#home-blue-updated").textContent = (stale ? "Último dato guardado · " : "Actualizado · ") +
      (updated && !Number.isNaN(updated.getTime()) ? updated.toLocaleString("es-AR", { dateStyle:"short", timeStyle:"short" }) : "hora no informada") +
      (stale ? " · sin conexión" : "");
    if (data.prices.length) { renderPrices($("#price-search")?.value || ""); renderHomePriceSearch($("#home-price-search")?.value || ""); }
    renderReports(); renderDashboard();
  }
  // Con cotización manual, Inicio convierte con la misma que Precios y lo aclara.
  function renderRateSource() {
    const manual = data.settings.rateSource === "manual" && Number(data.settings.manualRate) > 0;
    $(".home-blue-card").classList.toggle("is-manual", manual);
    $("label[for=home-blue-usd]").textContent = manual ? `USD a pesos · tu dólar: ${money(data.settings.manualRate)}` : "USD a pesos";
  }
  function updateBlueConversion() {
    const input = $("#home-blue-usd");
    const output = $("#home-blue-ars");
    if (!input || !output) return;
    const usd = Number(String(input.value || "").replace(",", "."));
    const rate = getBlueRate();
    output.textContent = usd > 0 && rate > 0 ? formatBlue(usd * rate) : "";
  }
  async function loadBlueQuote() {
    const cached = localStorage.getItem("e30_blue_quote");
    if (cached) { try { renderBlueQuote(JSON.parse(cached), true); } catch (_) {} }
    try {
      const response = await fetch("https://dolarapi.com/v1/dolares/blue", { cache:"no-store" });
      if (!response.ok) throw new Error("Cotización no disponible");
      const quote = await response.json();
      if (!Number(quote.compra) || !Number(quote.venta)) throw new Error("Datos de cotización inválidos");
      localStorage.setItem("e30_blue_quote", JSON.stringify(quote));
      renderBlueQuote(quote, false);
    } catch (_) {
      if (!cached) $("#home-blue-updated").textContent = "No se pudo consultar la cotización";
      $(".home-blue-card").classList.add("is-stale");
    }
  }

  function renderHomePriceSearch(search = "") {
    const target = $("#home-price-results");
    if (!target) return;
    const query = search.trim().toLocaleLowerCase("es-AR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!query) { target.innerHTML = ""; return; }
    const words = query.split(/\s+/).filter(Boolean);
    const rows = data.prices.filter((price) => {
      const haystack = [price.marca || "", price.modelo || "", price.servicio || ""].join(" ").toLocaleLowerCase("es-AR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return words.every((word) => haystack.includes(word));
    }).sort((a,b) => Number(b.activo) - Number(a.activo)).slice(0,8);
    const parts = data.stockItems.filter((item) => item.activo && words.every((word) => fold([item.nombre, item.categoria, item.sku].join(" ")).includes(word))).sort((a, b) => Number(b.cantidad) - Number(a.cantidad)).slice(0, 8);
    const partsHtml = parts.length ? `<div class="home-stock"><p class="home-stock-title">En stock</p>${parts.map((item) => { const qty = Number(item.cantidad); return `<div class="home-stock-row"><span>${esc(item.nombre)}</span><b class="${qty > 0 ? "goal-ok" : "goal-missing"}">${qty > 0 ? `${qty} ${qty === 1 ? "unidad" : "unidades"}` : "No hay"}</b></div>`; }).join("")}</div>` : "";
    target.innerHTML = partsHtml + (rows.map((price) => {
      const brand = String(price.marca || "iPhone"), model = String(price.modelo || "");
      const title = model.toLowerCase().startsWith(brand.toLowerCase()) ? model : (brand + " " + model).trim();
      const shown=formatPriceDisplay(price); return '<article class="home-price-result"><div><b>' + esc(title) + '</b><small>' + esc(price.servicio) + (price.activo ? "" : " · En pausa") + '</small></div><strong><span>' + shown.main + '</span><small>' + shown.secondary + '</small></strong><button class="icon-copy" type="button" data-copy-price="' + price.id + '" aria-label="Copiar precio">Copiar</button></article>';
    }).join("") || (parts.length ? "" : '<p class="muted">No encontramos precios ni stock con esa búsqueda.</p>'));
  }
  function updateBackupStatus() {
    const label = $("#home-backup-status");
    if (!label) return;
    const stamp = localStorage.getItem("e30_last_backup_download");
    label.textContent = stamp ? "Último respaldo descargado: " + new Date(stamp).toLocaleString("es-AR") : "Todavía no descargaste un respaldo desde este dispositivo";
  }
  async function fetchAllRows(table, columns = "*") {
    const rows = [];
    for (;;) {
      const { data: page, error } = await sb.from(table).select(columns).order("id", { ascending: true }).range(rows.length, rows.length + 499);
      if (error) throw new Error(`${table}: ${error.message}`);
      if (!page?.length) return rows;
      rows.push(...page);
    }
  }
  async function downloadDataBackup() {
    const button = $("#home-backup"); button.disabled = true;
    try { await createDataBackup(); }
    catch (error) { notice("No se descargó el respaldo. " + (error.message || error), true); }
    finally { button.disabled = false; }
  }
  // Lee todo desde la base, incluido el historial de E30. Si una tabla falla, no genera un respaldo incompleto.
  async function readAllData() {
    const missing = [];
    const extra = (name, job) => job.catch(() => { missing.push(name); return null; });
    const [allOrders, clients, prices, cash, stockItems, sales, claims, orderParts, orderHistory, stockMoves, settings, phones, phonePayments, quotes] = await Promise.all([
      fetchAllRows("ordenes", "*,pagos(*)"), fetchAllRows("clientes"), fetchAllRows("precios"),
      fetchAllRows("caja_movimientos"), fetchAllRows("stock_items"), fetchAllRows("ventas", "*,venta_items(*)"), fetchAllRows("reclamos_garantia"), fetchAllRows("orden_repuestos"),
      extra("historial de órdenes", fetchAllRows("orden_historial")), extra("movimientos de stock", fetchAllRows("stock_movimientos")),
      extra("configuración", (async () => { const { data: row, error } = await sb.from("business_settings").select("settings").maybeSingle(); if (error) throw error; return row?.settings || null; })()),
      data.phonesOn ? fetchAllRows("equipos") : [], data.phonesOn ? fetchAllRows("equipo_pagos") : [], data.quotesOn ? fetchAllRows("presupuestos") : [],
    ]);
    return { missing, data: {
      clients, orders: allOrders.filter((order) => !order.borrada), prices, trash: allOrders.filter((order) => order.borrada),
      cash, stockItems, sales, claims, orderParts, orderHistory, stockMoves, settings, phones, phonePayments, quotes
    } };
  }
  async function createDataBackup() {
    notice("Preparando respaldo completo…");
    const { missing, data: saved } = await readAllData(), backup = { app: "Gestion30", version: 3, missing, createdAt: new Date().toISOString(), data: saved };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "g30-i30-respaldo-" + new Date().toISOString().slice(0,10) + ".json";
    document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    localStorage.setItem("e30_last_backup_download", backup.createdAt);
    updateBackupStatus();
    notice(missing.length ? `Respaldo descargado, pero sin: ${missing.join(", ")}.` : "Respaldo descargado (sin las fotos). Guardalo también en otro lugar seguro.", Boolean(missing.length));
  }

  // ---- Restaurar un respaldo ----
  // Necesita la migración 20270103. Compara el archivo con lo actual y agrega solo lo que falta.
  async function chooseBackupFile() {
    const input = document.createElement("input"); input.type = "file"; input.accept = ".json,application/json";
    input.addEventListener("change", () => { if (input.files?.[0]) openRestore(input.files[0]); }, { once: true }); input.click();
  }
  function restoreUnitText({ table, row: x }) {
    return {
      clientes: () => [x.nombre, x.telefono || "Sin teléfono"], ordenes: () => [`#${x.id} · ${x.modelo || "Equipo"}`, `${x.cliente || x.gremio || "Sin nombre"} · ${shortDay(x.creada)}${x.borrada ? " · en papelera" : ""}`, orderMoney(x.total, x)],
      equipos: () => [Rules.phoneName(x), x.vendido ? `Vendido a ${x.cliente} el ${shortDay(x.vendido)}` : "Disponible", x.vendido ? orderMoney(x.venta_precio, x.venta_moneda) : orderMoney(x.precio, x.precio_moneda)], ventas: () => [`Venta #${x.id} · ${x.concepto || "Venta"}`, `${x.cliente || "Consumidor final"} · ${shortDay(x.creado)}`, money(x.total)],
      stock_items: () => [x.nombre, `${Number(x.cantidad)} en stock`, money(x.precio)], precios: () => [x.modelo, x.servicio, money(x.precio)], reclamos_garantia: () => [`Orden #${x.orden_id}`, x.motivo],
      caja_movimientos: () => [x.concepto, `${x.tipo} · ${shortDay(x.creado)}`, orderMoney(x.importe, x)], pagos: () => { const order = [...data.orders, ...data.trash].find((o) => String(o.id) === String(x.orden_id)); return [`Orden #${x.orden_id} · ${order?.modelo || "Equipo"}`, `${x.medio || "Efectivo"} · ${shortDay(x.creado)}`, orderMoney(x.importe, order)]; },
    }[table]();
  }
  async function openRestore(file) {
    if (data.busy) return; data.busy = true;
    try {
      notice("Comparando el respaldo con lo que tenés ahora…");
      const backup = Rules.readBackup(await file.text()), { error } = await sb.rpc("e30_restaurar_respaldo", { p_datos: {}, p_enlaces: {} });
      if (error) throw error.code === "PGRST202" ? new Error("Restaurar todavía no está activado en tu base.") : error;
      const current = await readAllData(); if (current.missing.length) throw new Error(`No se pudo leer ${current.missing.join(" ni ")}. Probá de nuevo.`);
      const plan = Rules.restorePlan(backup.data, current.data), made = date(backup.createdAt); $("#notice").hidden = true;
      if (plan.clash) throw new Error("Este respaldo es de otra base: hay números iguales que son de registros distintos. No se cambió nada.");
      const skipped = plan.skipped ? `<p class="muted">${plan.skipped === 1 ? "Hay 1 pago, repuesto o movimiento de Caja que no se restaura solo" : `Hay ${plan.skipped} pagos, repuestos o movimientos de Caja que no se restauran solos`}, porque su orden o venta sigue cargada y podrían no coincidir los números. Revisalos ahí.</p>` : "";
      if (!plan.groups.length && !plan.settings) { openModal("No falta nada", "RESPALDO", `<p>Todo lo que se puede recuperar del respaldo del ${made} ya está en Gestion30.</p>${skipped}`, '<button class="button" type="button" data-close>Cerrar</button>'); $("#modal-form").dataset.action = "dismiss"; return; }
      const row = (group, x, i) => { const [title, detail, value] = restoreUnitText(x); return `<label class="check-row"><input type="checkbox" data-restore-unit="${group.key}:${i}" ${group.checked ? "checked" : ""}><span><b>${esc(title)}</b><small>${esc(detail || "")}</small></span>${value ? `<b class="money">${value}</b>` : ""}</label>`; };
      openModal("Restaurar respaldo", `DEL ${made}`, `<p>Esto está en el respaldo y <b>ya no está en Gestion30</b>. Se agrega solo lo que dejes tildado. Lo que tenés cargado no se cambia ni se borra.</p><p class="muted">Si borraste algo a propósito, destildalo para que no vuelva. Las fotos no están en el respaldo.</p>
        ${plan.groups.map((group) => `<div class="restore-group"><label class="check-row"><input type="checkbox" data-restore-group="${group.key}" ${group.checked ? "checked" : ""}><span><b>${group.label}</b>${group.key === "pagos" ? "<small>Pueden haberse borrado a propósito. Revisalos antes de tildarlos.</small>" : ""}</span><b class="money">${group.units.length}</b></label>${group.plain ? "" : `<details><summary>Ver detalle</summary>${group.units.map((x, i) => row(group, x, i)).join("")}</details>`}</div>`).join("")}
        ${plan.settings ? '<label class="check-row"><input type="checkbox" id="restore-settings"><span><b>Usar la configuración del respaldo</b><small>Es distinta a la actual y la reemplaza: datos del negocio, mensajes, garantía y gastos fijos.</small></span></label>' : ""}${skipped}${backup.missing?.length ? `<p class="delivery-warning">Este respaldo se descargó sin: ${esc(backup.missing.join(", "))}.</p>` : ""}`, actionButtons("Cancelar", "Restaurar lo tildado"));
      const form = $("#modal-form"), body = $("#modal-body"); form.dataset.action = "restore-backup"; form._restore = plan;
      body.querySelectorAll("[data-restore-group]").forEach((main) => {
        const units = [...main.closest(".restore-group").querySelectorAll("[data-restore-unit]")];
        main.addEventListener("change", () => { units.forEach((x) => { x.checked = main.checked; }); });
        units.forEach((x) => x.addEventListener("change", () => { const on = units.filter((y) => y.checked).length; main.checked = on === units.length; main.indeterminate = on > 0 && on < units.length; }));
      });
    } catch (error) { notice(Rules.isUncertain(error) ? "No hay conexión. No se cambió nada." : error.message || "No se pudo leer el respaldo.", true); }
    finally { data.busy = false; }
  }
  async function restoreBackup(form) {
    const plan = form._restore, attempt = data.attempt ||= {}, ticked = (key) => $(`[data-restore-group="${key}"]`).checked;
    if (!attempt.restore) {
      const units = plan.groups.flatMap((group) => group.plain ? (ticked(group.key) ? group.units : []) : group.units.filter((_, i) => $(`[data-restore-unit="${group.key}:${i}"]`).checked)), withSettings = Boolean($("#restore-settings")?.checked);
      if (!units.length && !withSettings) throw new Error("Tildá al menos una cosa para restaurar.");
      if (!window.confirm(`${units.length ? `Se ${units.length === 1 ? "va a agregar 1 elemento" : `van a agregar ${units.length} elementos`}. Lo que tenés cargado no se cambia.` : ""}${withSettings ? " La configuración actual se reemplaza por la del respaldo." : ""} ¿Restaurar?`.trim())) return false;
      attempt.restore = { ...Rules.restorePayload(plan, units), withSettings, count: units.length };
    }
    // Repetir después de un corte es seguro: lo que ya entró no se duplica.
    const { rows, links, withSettings, count } = attempt.restore;
    try { const { error } = await sb.rpc("e30_restaurar_respaldo", { p_datos: rows, p_enlaces: links }); if (error) throw error; }
    catch (error) { if (!Rules.isUncertain(error)) attempt.restore = null; throw error; }
    if (withSettings) { await storeSettings((saved) => ({ ...saved, ...plan.settings })); await loadCloudSettings(); }
    notice(`Respaldo restaurado: ${[count ? (count === 1 ? "volvió 1 elemento" : `volvieron ${count} elementos`) : "", withSettings ? "configuración recuperada" : ""].filter(Boolean).join(" y ")}.`); return true;
  }
  const dayStart = (value, offset = 0) => { const d = new Date(value); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset); };
  const daysSince = (value) => Math.round((dayStart(Date.now()) - dayStart(value)) / 86400000);
  let amountsHidden = false; try { amountsHidden = localStorage.getItem("gestion30_hide_amounts") === "1"; } catch { /* sin almacenamiento */ }
  function renderDay() {
    if (!known("cash", "orders")) { $("#day-amount").textContent = "—"; $("#day-compare").textContent = ""; $("#day-bars").innerHTML = ""; $("#day-detail").textContent = data.failed.size ? "No pudimos cargar los cobros." : "Cargando…"; return; }
    const rate = getBlueRate(); const cash = data.cash.filter((x) => x.sucursal === "i30" && x.tipo === "Ingreso"); const orders = data.orders.filter((x) => x.negocio === "i30");
    const days = Array.from({ length: 7 }, (_, i) => {
      const from = dayStart(Date.now(), i - 6), to = dayStart(Date.now(), i - 5); const inside = (value) => value && new Date(value) >= from && new Date(value) < to;
      const sums = currencySums(cash.filter((x) => inside(x.creado)), (x) => x.importe);
      return { from, sums, value: sums.ars + (rate ? sums.usd * rate : 0), arrived: orders.filter((x) => inside(x.creada)).length, delivered: orders.filter((x) => x.estado === "Entregado" && inside(x.entregada)).length };
    });
    const today = days[6], yesterday = days[5], top = Math.max(...days.map((x) => x.value)); const show = (value) => amountsHidden ? "$ •••••" : money(value);
    $("#day-amount").textContent = show(today.value);
    $("#day-hide").setAttribute("aria-pressed", String(amountsHidden)); $("#day-hide").textContent = amountsHidden ? "Mostrar" : "Ocultar";
    const gap = today.value - yesterday.value;
    $("#day-compare").innerHTML = amountsHidden ? "" : !top ? "Todavía no hay cobros en los últimos 7 días." : !today.value && !yesterday.value ? "Ayer tampoco hubo cobros." : gap > 0 ? `<b class="goal-ok">▲ ${money(gap)} más que ayer</b>` : gap === 0 ? "Igual que ayer." : `Ayer cobraste ${money(yesterday.value)}. Te faltan ${money(-gap)} para igualarlo.`;
    const short = (value) => value >= 1000000 ? `${(value / 1000000).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M` : `${Math.round(value / 1000)} mil`;
    const best = days.findIndex((x) => x.value === top);
    $("#day-bars").hidden = !top;
    $("#day-bars").innerHTML = days.map((x, i) => {
      const name = i === 6 ? "Hoy" : x.from.toLocaleDateString("es-AR", { weekday: "short" }).replace(".", ""); const full = i === 6 ? "Hoy" : x.from.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "numeric" });
      const text = `${full}: ${show(x.value)} · ${x.arrived} ${x.arrived === 1 ? "ingreso" : "ingresos"} · ${x.delivered} ${x.delivered === 1 ? "entrega" : "entregas"}`;
      return `<button type="button" class="day-bar${i === 6 ? " is-today" : ""}" data-day-text="${esc(text)}" aria-label="${esc(text)}" title="${esc(text)}"><span class="day-value">${!amountsHidden && x.value && (i === 6 || i === best) ? short(x.value) : ""}</span><span class="day-track"><i style="height:${x.value ? Math.max(4, x.value / top * 100) : 0}%"></i></span><span class="day-name">${esc(name)}</span></button>`;
    }).join("");
    const usdMissing = !rate && days.some((x) => x.sums.usd);
    $("#day-detail").textContent = usdMissing ? "Sin cotización: los cobros en dólares no están sumados." : `Hoy: ${today.arrived} ${today.arrived === 1 ? "ingreso" : "ingresos"} y ${today.delivered} ${today.delivered === 1 ? "entrega" : "entregas"}.${top ? ` En 7 días: ${show(days.reduce((sum, x) => sum + x.value, 0))}.` : ""}`;
  }
  const orderPerson = (order) => order.clientes?.nombre || order.gremio || order.cliente || "Sin nombre";
  function homeRow(order, when, action = "") {
    const due = order.estado === "Listo" ? Rules.balance(order) : 0;
    return `<div class="home-row"><button type="button" class="home-row-main" data-order="${order.id}"><span class="home-row-top"><b>${esc(order.modelo || "Equipo")}</b>${due > 0 ? `<b class="home-row-due">${orderMoney(due, order)}</b>` : ""}</span><small><span>${esc(orderPerson(order))}</span> · ${when}</small></button>${action}</div>`;
  }
  function renderReady(active) {
    const rows = active.filter((x) => x.estado === "Listo").sort((a, b) => new Date(a.actualizada || a.creada) - new Date(b.actualizada || b.creada));
    $("#ready-count").textContent = known("orders") ? rows.length : "—"; $("#ready-count").classList.toggle("has-some", rows.length > 0);
    const due = currencySums(rows, (x) => Rules.balance(x));
    $("#ready-due").hidden = !(due.ars || due.usd); $("#ready-due").innerHTML = `Te queda por cobrar <b>${amountsHidden ? "$ •••••" : due.ars || !due.usd ? formatCashSums(due) : formatUSD(due.usd)}</b>`;
    $("#ready-list").innerHTML = rows.slice(0, 5).map((x) => { const days = daysSince(x.actualizada || x.creada); return homeRow(x, days <= 0 ? "listo hoy" : days === 1 ? "listo desde ayer" : `listo hace ${days} días`, `<button type="button" class="button ready-send" data-ready-message="${x.id}">${icon("chat")}Avisar</button>`); }).join("")
      + (rows.length > 5 ? `<p class="muted">Y ${rows.length - 5} más en Órdenes.</p>` : "") || (known("orders") ? '<p class="home-clear"><span aria-hidden="true">✓</span>Ningún equipo esperando que lo retiren.</p>' : emptyState("orders", ""));
  }
  function renderLate(active) {
    const rows = active.filter((x) => x.estado !== "Listo" && daysSince(x.creada) >= 3).sort((a, b) => new Date(a.creada) - new Date(b.creada));
    $("#home-late").hidden = !rows.length;
    $("#late-list").innerHTML = rows.slice(0, 5).map((x) => homeRow(x, `${esc(x.estado || "Recibido")} · ${esc(x.falla || "Sin falla cargada")}`, `<span class="late-days">${daysSince(x.creada)} días</span>`)).join("") + (rows.length > 5 ? `<p class="muted">Y ${rows.length - 5} más en Órdenes.</p>` : "");
  }
  function openReadyMessage(orderId) {
    const order = data.orders.find((x) => String(x.id) === String(orderId)); if (!order) return;
    const phone = whatsappPhone(order);
    const message = Rules.fillMessage(messageTemplate("listo"), messageValues(order, "listo"));
    openModal("Avisar que está listo", `ORDEN #${order.id} · ${esc(order.modelo || "")}`, `${phone ? "" : '<p class="muted">Esta orden no tiene teléfono: en WhatsApp vas a elegir a quién mandárselo.</p>'}<div class="field"><label for="ready-text">Podés cambiarlo antes de mandarlo</label><textarea id="ready-text" class="delivery-text">${esc(message)}</textarea></div>`,
      '<button class="button" type="button" data-close>Ahora no</button><button class="button primary" type="button" id="ready-send">Enviar por WhatsApp</button>');
    $("#ready-send").addEventListener("click", () => { window.open(`https://wa.me/${phone}?text=${encodeURIComponent($("#ready-text").value)}`, "_blank", "noopener"); closeModal(); });
  }
  function renderDashboard() {
    if (!$("#home-orders-list")) return;
    renderRestock();
    const active = data.orders.filter(x => x.negocio === "i30" && !["Entregado","No reparable","Cancelado"].includes(x.estado));
    $("#home-active").textContent = !known("orders") ? "" : !active.length ? "Ningún equipo en el taller" : active.length === 1 ? "1 equipo en el taller" : `${active.length} equipos en el taller`;
    renderDay(); renderReady(active); renderLate(active);
    const recent = [...active].filter(order => order.negocio === "i30").sort((a,b) => new Date(b.creada || 0) - new Date(a.creada || 0)).slice(0,5);
    $("#home-orders-list").innerHTML = recent.map(order => {
      const client = order.clientes?.nombre || order.cliente || order.gremio || "Cliente sin nombre";
      const phone = formatPhone(order.telefono || order.clientes?.telefono || "");
      const model = order.modelo || "Equipo sin modelo"; const fault = order.falla || "Trabajo sin descripción";
      const balance = Rules.balance(order);
      const totalLabel = Number(order.total || 0) > 0 ? orderMoney(order.total, order) : "A presupuestar";
      return `<article class="order-row home-order-row" data-order="${order.id}">
        <span class="home-order-number">#${order.id}</span>
        <div class="row-main home-order-copy"><b class="home-device-model">${esc(model)}</b><span class="home-device-fault">${esc(fault)}</span></div>
        <div class="home-order-client"><b>${esc(client)}</b><small>${esc(phone || "Sin teléfono")}</small></div>
        <div class="home-order-meta"><button type="button" class="state-pill state-pill-action ${stateClass(order.estado)}" data-quick-state="${order.id}" aria-label="Cambiar estado de la orden ${order.id}">${esc(order.estado || "Pendiente")} <span aria-hidden="true">▾</span></button></div>
        <div class="home-order-balance"><b>${balance > 0 ? orderMoney(balance, order) : totalLabel}</b><small>${balance > 0 ? "Saldo pendiente" : (Number(order.total || 0) > 0 ? "Total" : "Sin presupuesto")}</small></div>
        <time class="home-order-date">${esc(date(order.creada))}</time>
      </article>`;
    }).join("") || emptyState("orders", "No hay órdenes activas. Cuando ingreses un equipo, aparecerá acá.");
  }
  function renderStats() {
    const active = data.orders.filter((order) => order.negocio === "i30" && !["Entregado", "No reparable", "Cancelado"].includes(order.estado));
    $("#stat-active").textContent = known("orders") ? active.length : "—";
    $("#stat-ready").textContent = known("orders") ? active.filter((order) => order.estado === "Listo").length : "—";
    $("#stat-balance").textContent = known("orders") ? formatCashSums(currencySums(data.orders.filter(order => order.negocio === "i30" && !["Cancelado", "No reparable"].includes(order.estado)), order => Rules.balance(order))) : "—";
  }
  function whatsappPhone(order) {
    let phone = String(order?.telefono || order?.clientes?.telefono || "").replace(/\D/g, "");
    if (phone.startsWith("00")) phone = phone.slice(2);
    if (phone.startsWith("0")) phone = phone.slice(1);
    if (phone.startsWith("15") && phone.length === 10) return "54911" + phone.slice(2);
    if (phone.length === 10) return "549" + phone;
    if (phone.startsWith("54") && !phone.startsWith("549")) return "549" + phone.slice(2);
    return phone;
  }
  const messageTemplate = (kind, settings = data.settings) => settings[kind === "listo" ? "messageReady" : "messageDelivery"] || Rules.DEFAULT_MESSAGES[kind];
  function trackingUrl(order) { if (!order.tracking_token) return ""; const url = new URL("seguimiento.html", location.href); url.searchParams.set("t", order.tracking_token); return url.href; }
  // Lo único que puede entrar en un mensaje. Costos, notas internas y códigos no están disponibles a propósito.
  function messageValues(order, kind, settings = data.settings) {
    const guild = order.tipo === "Gremio"; const due = Rules.balance(order);
    const days = order.garantia_dias == null ? 30 : Number(order.garantia_dias);
    const from = new Date(order.entregada || Date.now()); const until = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
    return {
      cliente: guild ? orderPerson(order) : String(orderPerson(order)).trim().split(/\s+/)[0], equipo: order.modelo || "equipo", orden: order.id,
      saldo: due > 0 ? orderMoney(due, order) : "", direccion: settings.i30Address || "", horario: settings.i30Hours || "",
      garantia: days > 0 ? until.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "",
      // En el mensaje va la versión corta con las mismas exclusiones; el texto completo queda en el comprobante.
      condiciones: days <= 0 ? "" : !order.garantia_condiciones || order.garantia_condiciones === DEFAULT_WARRANTY_TERMS ? "No cubre golpes, humedad ni si lo abre otro técnico." : order.garantia_condiciones,
      link: kind === "listo" ? trackingUrl(order) : guild ? "" : settings.i30Review || "",
    };
  }
  const deliveryMessage = (order) => Rules.fillMessage(messageTemplate("entrega"), messageValues(order, "entrega"));
  function openDeliveryMessage(orderId) {
    const order = data.orders.find((x) => String(x.id) === String(orderId)) || (String(data.currentOrder?.id) === String(orderId) ? data.currentOrder : null); if (!order) return;
    const due = Rules.balance(order); const phone = whatsappPhone(order);
    const warnings = [due > 0 ? `<p class="delivery-warning">Ojo: falta cobrar ${orderMoney(due, order)}.</p>` : "", !phone ? '<p class="delivery-warning">Esta orden no tiene teléfono. Cargalo con Editar para poder mandarle el mensaje.</p>' : "", order.tipo !== "Gremio" && !data.settings.i30Review ? '<p class="muted">Para pedir la reseña, pegá tu link de Google en Configuración.</p>' : ""].join("");
    openModal("Mensaje de entrega", `ORDEN #${order.id} · ${esc(order.modelo || "")}`, `${warnings}<div class="field"><label for="delivery-text">Podés cambiarlo antes de mandarlo</label><textarea id="delivery-text" class="delivery-text">${esc(deliveryMessage(order))}</textarea></div>`,
      `<button class="button" type="button" data-close>Ahora no</button><button class="button primary" type="button" id="delivery-send" ${phone ? "" : "disabled"}>Enviar por WhatsApp</button>`);
    $("#delivery-send").addEventListener("click", () => { window.open(`https://wa.me/${phone}?text=${encodeURIComponent($("#delivery-text").value)}`, "_blank", "noopener"); closeModal(); });
  }
  function warrantyField(value) {
    const choice = Number(value) === 0 ? "Sin garantía" : String(value); const options = ["Sin garantía", "30", "60", "90", "180"];
    if (!options.includes(choice)) options.push(choice);
    return selectField("Garantía (días)", "garantia_dias", options, choice);
  }
  function formatPhone(value) {
    const digits = String(value || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("549") && digits.length >= 12) return "+54 9 " + digits.slice(3,5) + " " + digits.slice(5);
    if (digits.startsWith("54") && digits.length >= 11) return "+54 " + digits.slice(2,4) + " " + digits.slice(4);
    if (digits.startsWith("0") && digits.length >= 10) return digits.slice(0,2) + " " + digits.slice(2,6) + "-" + digits.slice(6);
    if (digits.length === 10) return digits.slice(0,2) + " " + digits.slice(2,6) + "-" + digits.slice(6);
    return digits;
  }
  function renderOrders(rows = data.orderRows || data.orders, target = "#orders-list") {
    const branch = $("#branch-filter")?.value || "i30";
    const state = $("#state-filter")?.value || "";
    const filtered = rows.filter((order) => (!branch || order.negocio === branch) && (!state || order.estado === state));
    $("#order-count").textContent = `${filtered.length} ${filtered.length === 1 ? "orden" : "órdenes"}`;
    const tableHeader = target === "#orders-list" ? "<div class=\"order-table-head\"><span>Orden</span><span>Equipo / falla</span><span>Cliente</span><span>Estado</span><span>Total y saldo</span><span>Fecha</span></div>" : "";
    $(target).innerHTML = tableHeader + filtered.map((order) => {
      const client = order.clientes?.nombre || order.cliente || order.gremio || "Cliente sin nombre";
      const phone = formatPhone(order.telefono || order.clientes?.telefono || "");
      const due = Rules.balance(order);
      const totalLabel = Number(order.total || 0) > 0 ? orderMoney(order.total, order) : "A presupuestar";
      return `<article class="order-row order-table-row" data-order="${order.id}">
        <b class="order-no">#${order.id}</b>
        <div class="row-main order-device"><b>${esc(order.modelo || "Equipo sin modelo")}</b><small>${esc(order.falla || "Trabajo sin descripción")}</small></div>
        <div class="order-client"><b>${esc(client)}</b><small>${esc(phone || "Sin teléfono")}</small></div>
        <div class="order-state"><span class="state-pill ${stateClass(order.estado)}">${esc(order.estado || "Pendiente")}</span></div>
        <div class="money order-balance"><b>${totalLabel}</b><small>${due > 0 ? "Debe " + orderMoney(due, order) : (Rules.isVoid(order) ? "No se cobra" : Number(order.total || 0) > 0 ? "Saldo cubierto" : "Sin presupuesto")}</small></div>
        <time class="order-date">${esc(date(order.creada))}</time>
      </article>`;
    }).join("") || emptyState("orders", rows.length || $("#order-search").value.trim() ? "No hay órdenes con esa búsqueda o filtro." : "Todavía no hay órdenes para mostrar.");
  }
  function renderClients(search = "") {
    const terms = fold(search).split(/\s+/).filter(Boolean), guilds = renderClients.tab === "gremios";
    $$("[data-client-tab]").forEach((x) => { const on = (x.dataset.clientTab === "gremios") === guilds; x.classList.toggle("active", on); x.setAttribute("aria-pressed", String(on)); });
    $("#client-search").placeholder = guilds ? "Buscar gremio…" : "Buscar por nombre o teléfono…"; $("#new-client").hidden = guilds;
    if (guilds) {
      const accounts = known("orders") ? Rules.guildAccounts(data.orders).filter((x) => terms.every((term) => fold(x.name).includes(term))) : [];
      $("#clients-list").innerHTML = accounts.map((x) => `<button type="button" class="client-card" data-guild="${esc(x.key)}"><b>${esc(x.name)}</b><span>${x.rows.length === 1 ? "1 equipo" : `${x.rows.length} equipos`}${x.since ? ` · debe desde el ${shortDay(x.since)}` : ""}</span><span class="client-orders">${x.delivered.length ? `Debe ${formatCashSums(x.owed)}` : "Al día"}</span></button>`).join("")
        || emptyState("orders", terms.length ? "No encontramos gremios con esa búsqueda." : "Todavía no hay órdenes de gremio.");
      return;
    }
    const rows = data.clients.filter((client) => terms.every((term) => fold(`${client.nombre} ${client.telefono || ""} ${client.email || ""}`).includes(term)));
    $("#clients-list").innerHTML = rows.map((client) => {
      return `<article class="client-card" data-client="${esc(client.id)}"><b>${esc(client.nombre)}</b><span>${esc(client.telefono || "Sin teléfono")}${client.email ? ` · ${esc(client.email)}` : ""}</span><span class="client-orders">Ver equipos, gastos y garantías</span></article>`;
    }).join("") || emptyState("clients", terms.length ? "No encontramos clientes con esa búsqueda." : "Todavía no hay clientes. Se crean solos al cargar una orden.");
  }
  function renderPrices(search = "") {
    const words = search.toLocaleLowerCase("es-AR").split(/\s+/).filter(Boolean);
    const category = (document.querySelector("#view-precios .filter-chip.active")?.dataset.priceCategory || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const collator = new Intl.Collator("es-AR", { numeric: true, sensitivity: "base" });
    const rows = data.prices.filter((price) => {
      const haystack = `${price.marca || ""} ${price.modelo || ""} ${price.servicio || ""}`.toLocaleLowerCase("es-AR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (!words.every((word) => haystack.includes(word))) return false;
      if (!category) return true;
      if (category === "otro") return !/(pantalla|display|bater|camara|carga|pin)/i.test(haystack);
      return haystack.includes(category);
    }).sort((a,b) => {
      return collator.compare(a.marca || "iPhone", b.marca || "iPhone") || collator.compare(a.modelo || "", b.modelo || "") || collator.compare(a.servicio || "", b.servicio || "");
    });
    $("#price-count").textContent = `${rows.length} tarifas`;
    $("#prices-list").innerHTML = rows.slice(0, renderPrices.limit || 80).map((price) => {
      const brand = String(price.marca || "iPhone"), model = String(price.modelo || "");
      const title = model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`.trim();
      return `<article class="order-row price-row${price.activo ? "" : " paused"}"><div class="row-main price-device"><b>${esc(title)}</b><small>${esc(price.servicio)}${price.activo ? "" : " · En pausa"}</small></div><div class="money price-value"><b>${formatPriceDisplay(price).main}</b><small>${formatPriceDisplay(price).secondary}</small></div><button class="icon-copy" type="button" data-copy-price="${price.id}" aria-label="Copiar precio"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg></button><div class="price-actions"><button class="button" data-edit-price="${price.id}">Editar</button><button class="button ${price.activo ? "danger" : ""}" data-toggle-price="${price.id}" data-active="${price.activo}">${price.activo ? "Pausar" : "Activar"}</button></div></article>`;
    }).join("") + (rows.length > (renderPrices.limit || 80) ? `<button class="button more-prices" type="button" data-more-prices="1">Mostrar más (${rows.length - (renderPrices.limit || 80)} restantes)</button>` : "") || emptyState("prices", data.prices.length ? "No encontramos precios con esa búsqueda o categoría." : 'Todavía no hay tarifas cargadas.<div class="empty-actions"><button class="button primary" data-empty-add-price>＋ Agregar tarifa</button><button class="button" data-empty-bulk-price>Carga masiva</button></div>');
  }
  function openBulkPriceImport() {
    const body = '<p class="muted">Importá un CSV con columnas: marca, modelo, servicio, precio. La columna precio se interpreta en pesos y se convierte a USD con el dólar blue venta actual.</p><div class="field"><label for="price-csv-file">Archivo CSV</label><input id="price-csv-file" type="file" accept=".csv,text/csv"></div>';
    openModal("Carga masiva de precios", "IMPORTAR TARIFAS", body, '<button class="button" type="button" data-close>Cancelar</button><button class="button primary" type="button" id="confirm-price-import">Importar CSV</button>');
    $("#confirm-price-import").addEventListener("click", async () => {
      const file = $("#price-csv-file").files?.[0];
      if (!file) return notice("Seleccioná un archivo CSV.", true);
      try {
        const raw = await file.text();
        const lines = raw.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
        const sep = (lines[0] || "").includes(";") && !(lines[0] || "").includes(",") ? ";" : ","; const parse = (line) => line.split(sep).map((cell) => cell.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
        const headers = parse(lines.shift()).map(x => x.toLowerCase());
        const indexes = ["marca","modelo","servicio","precio"].map(key => headers.indexOf(key));
        if (indexes.some(i => i < 0)) throw new Error("El CSV debe incluir las columnas marca, modelo, servicio y precio.");
         const rate=getBlueRate(); if(!rate) throw new Error("No hay cotización blue disponible. Volvé a intentar cuando cargue el dólar del Inicio.");
         const rows=lines.map(line=>{const cells=parse(line);const ars=Number(String(cells[indexes[3]]||"").replace(/[$. ]/g,"").replace(",", "."));return {marca:cells[indexes[0]]||"iPhone",modelo:cells[indexes[1]]||"",servicio:cells[indexes[2]]||"",precio:ars,precio_usd:ars/rate,activo:true};}).filter(x=>x.modelo&&x.servicio&&Number.isFinite(x.precio)&&x.precio>=0);
        if (!rows.length) throw new Error("No encontré filas válidas para importar."); const known = new Set(data.prices.map(p => [p.marca || "iPhone", p.modelo, p.servicio].join("|").toLowerCase())); const fresh = rows.filter(r => !known.has([r.marca, r.modelo, r.servicio].join("|").toLowerCase())); if (!fresh.length) throw new Error("Todas las tarifas del archivo ya existían; no se agregó nada.");
        if (!window.confirm("Se agregarán "+fresh.length+" tarifas nuevas"+(rows.length>fresh.length?" ("+(rows.length-fresh.length)+" repetidas se omiten)":"")+". ¿Continuar?")) return;
        const {error}=await sb.from("precios").insert(fresh);
        if(error) throw error;
        notice(fresh.length+" tarifas importadas."); closeModal(); await refresh();
      } catch(error) { notice("No se pudo importar: "+(error.message||error),true); }
    });
  }
  function renderTrash() {
    $("#trash-list").innerHTML = data.trash.map((order) => `<article class="order-row trash-row"><b class="order-no">#${order.id}</b><div class="row-main"><b>${esc(order.cliente || order.gremio || "Cliente")}</b><small>${esc(order.modelo || "")} · Eliminada ${date(order.borrada)}</small></div><button class="button" data-restore="${order.id}">Restaurar</button></article>`).join("") || emptyState("trash", "La papelera está vacía.");
  }
  function renderCurrent() {
    renderOrders(); renderClients($("#client-search").value); renderDashboard(); renderPrices($("#price-search").value); renderTrash(); renderCash(); renderStock($("#stock-search").value); renderSales(); renderPhones(); renderClaims(); renderReports();
  }
  function setView(view) {
    if (data.view === "configuracion" && view !== "configuracion" && !confirmLeaveSettings()) return;
    if (view === "configuracion" && data.view !== view) showSettingsSection(data.settingsSection || "negocio");
    data.view = view;
    $$(".view").forEach((section) => { section.hidden = section.id !== `view-${view}`; });
    $$('[data-view]').forEach((button) => button.classList.toggle("active", button.dataset.view === view));
    const titles = { inicio: "Inicio", presupuestos: "Presupuestos", ordenes: "Órdenes de reparación", clientes: "Clientes", precios: "Precios de reparación", caja: "Caja y movimientos", stock: "Inventario y accesorios", ventas: "Ventas", iphones: "iPhones para vender", garantias: "Garantías y reclamos", reportes: "Reportes del negocio", costos: "Costos pendientes", papelera: "Papelera de órdenes", configuracion: "Configuración" };
    $("#new-order").hidden = view === "inicio" || view === "ordenes";
        $("#page-title").textContent = titles[view] || "Gestion30"; window.scrollTo(0, 0); $(".sidebar").classList.remove("open"); $("#sidebar-backdrop").classList.remove("visible"); $("#menu-toggle").setAttribute("aria-expanded","false"); $("#menu-toggle").setAttribute("aria-label","Abrir menú"); $("#menu-toggle").textContent="☰";
    if (view === "inicio") renderDashboard();
    if (view === "ordenes") showOrders().catch((error) => notice(error.message, true));
    if (["caja","stock","ventas","garantias","reportes","costos"].includes(view)) refresh().catch((error) => notice(error.message,true));
  }
  function openClientForm(client = null) {
    const body = `<div class="form-grid">${formField("Nombre completo *", "nombre", client?.nombre || "", "text", "span-2")}${formField("Teléfono", "telefono", client?.telefono || "", "tel")}${formField("Email", "email", client?.email || "", "email")}<div class="field span-2"><label for="f-notas">Notas</label><textarea id="f-notas" name="notas">${esc(client?.notas || "")}</textarea></div></div>`;
    openModal(client ? "Editar cliente" : "Nuevo cliente", "CLIENTES", body, actionButtons());
    $("#modal-form").dataset.action = "save-client"; $("#modal-form").dataset.id = client?.id || "";
  }
  function getE30Settings(){try{return JSON.parse(localStorage.getItem("gestion30_settings")||localStorage.getItem("e30_settings")||"{}")}catch(e){return {}}}
  const SETTING_FIELDS = { "cfg-i30-name": "i30Name", "cfg-i30-address": "i30Address", "cfg-i30-phone": "i30Phone", "cfg-i30-social": "i30Social", "cfg-i30-hours": "i30Hours", "cfg-i30-review": "i30Review", "cfg-warranty-days": "warrantyDays", "cfg-warranty-terms": "warrantyTerms", "cfg-currency-mode": "currencyMode", "cfg-rate-source": "rateSource", "cfg-manual-rate": "manualRate", "cfg-phone-margin": "phoneMargin", "cfg-message-ready": "messageReady", "cfg-message-delivery": "messageDelivery", ...Object.fromEntries(Rules.JOB_TYPES.map((x) => [`cfg-warranty-${x.key}`, `warranty_${x.key}`])) };
  const SETTING_DEFAULTS = { rateSource: "blue", currencyMode: "USD", messageReady: Rules.DEFAULT_MESSAGES.listo, messageDelivery: Rules.DEFAULT_MESSAGES.entrega };
  function applySettingsToForm() {
    Object.entries(SETTING_FIELDS).forEach(([id, key]) => { const field = $("#" + id); field.value = data.settings[key] || data.settings[key] === 0 ? data.settings[key] : SETTING_DEFAULTS[key] ?? (data.settings[key] === "" ? "" : field.defaultValue ?? ""); });
    $("#cfg-theme").value = data.settings.theme || "light"; $("#cfg-manual-rate-wrap").hidden = $("#cfg-rate-source").value !== "manual";
    data.settingsForm = readSettingsForm(); renderRateSource(); renderSettingsExtras(); markSettingsDirty();
  }
  function applyTheme() { document.body.classList.toggle("theme-dark", data.settings.theme === "dark"); }
  const settingsDirty = () => Boolean(data.settingsForm) && JSON.stringify(readSettingsForm()) !== JSON.stringify(data.settingsForm);
  function markSettingsDirty() { const dirty = settingsDirty(); $("#cfg-status").textContent = dirty ? "Hay cambios sin guardar" : ""; $("#cfg-discard").hidden = !dirty; $("#cfg-save-bar").hidden = !dirty && ["gastos", "apariencia", "respaldo"].includes(data.settingsSection); }
  function confirmLeaveSettings() { if (!settingsDirty()) return true; if (!confirm("Hay cambios sin guardar en Configuración. ¿Salir y descartarlos?")) return false; applySettingsToForm(); return true; }
  function showSettingsSection(section) {
    data.settingsSection = section;
    $$("[data-settings-section]").forEach((x) => { x.hidden = x.dataset.settingsSection !== section; });
    $$("[data-settings-tab]").forEach((x) => { const on = x.dataset.settingsTab === section; x.classList.toggle("active", on); x.setAttribute("aria-pressed", String(on)); if (on) x.scrollIntoView({ block: "nearest", inline: "center" }); });
    renderSettingsExtras(); markSettingsDirty();
  }
  const SAMPLE_ORDER = { id: 1024, negocio: "i30", tipo: "Particular", cliente: "Ana Ejemplo", telefono: "1100000000", modelo: "iPhone 13", falla: "Pantalla", estado_ingreso: "Raya en la tapa", moneda: "ARS", total: 150000, estado: "Listo", tracking_token: "ejemplo" };
  function renderSettingsExtras() {
    const settings = { ...data.settings, ...readSettingsForm() };
    const sample = { ...SAMPLE_ORDER, pagos: [{ importe: 50000 }], creada: new Date().toISOString(), entregada: new Date().toISOString(), garantia_dias: Rules.warrantyFor(settings, SAMPLE_ORDER.falla), garantia_condiciones: settings.warrantyTerms || DEFAULT_WARRANTY_TERMS };
    [["ready", "listo"], ["delivery", "entrega"]].forEach(([id, kind]) => {
      const text = $(`#cfg-message-${id}`).value, unknown = Rules.unknownVariables(text);
      $(`#cfg-preview-${id}`).textContent = Rules.fillMessage(text || Rules.DEFAULT_MESSAGES[kind], messageValues(sample, kind, settings));
      $(`#cfg-unknown-${id}`).textContent = unknown.length ? `No existe ${unknown.join(", ")}. Saldría escrito así.` : ""; $(`#cfg-unknown-${id}`).hidden = !unknown.length;
      $(`[data-message-reset="${id}"]`).disabled = !text || text === Rules.DEFAULT_MESSAGES[kind];
    });
    if (data.settingsSection === "garantia") {
      const type = $("#cfg-ticket-type").value, frame = $("#cfg-ticket-preview");
      const sheet = document.createElement("div"); sheet.innerHTML = ticketMarkup(sample, sample.pagos, type, settings);
      const qr = sheet.querySelector("#tracking-qr"); if (qr) qr.innerHTML = '<div style="display:grid;place-items:center;width:25mm;height:25mm;margin:3px auto;border:1px dashed #000">QR</div>';
      frame.srcdoc = `<html><head><meta charset="utf-8">${TICKET_STYLES}</head><body>${sheet.innerHTML}</body></html>`;
    }
    const costs = fixedCosts(), total = costs.reduce((sum, x) => sum + (Number(x.importe) || 0), 0);
    $("#cfg-fixed-list").innerHTML = costs.map((x) => `<div class="payment-row"><span>${esc(x.nombre)}</span><b>${money(x.importe)}</b></div>`).join("") + (costs.length ? `<div class="payment-row"><b>Total por mes</b><b>${money(total)}</b></div>` : '<p class="muted">Todavía no cargaste gastos fijos.</p>');
  }
  // La apariencia se guarda al elegirla, sin arrastrar otros cambios del formulario que no se hayan guardado.
  async function saveTheme() {
    const theme = $("#cfg-theme").value;
    data.settings = { ...data.settings, theme }; localStorage.setItem("gestion30_settings", JSON.stringify(data.settings));
    applyTheme();
    try { await storeSettings((saved) => ({ ...saved, theme })); notice(theme === "dark" ? "Modo oscuro guardado." : "Modo claro guardado."); } catch (error) { notice("El modo cambió en este equipo, pero no se pudo guardar en la nube.", true); }
  }
  async function loadCloudSettings(){const {data:sessionData}=await sb.auth.getSession();const user=sessionData?.session?.user;if(!user)return;const {data:row,error}=await sb.from("business_settings").select("settings").eq("owner_id",user.id).maybeSingle();if(error){notice("No se pudieron sincronizar preferencias: "+error.message,true);return;}if(row?.settings){data.settings=row.settings;}else{data.settings={...getE30Settings(),currencyMode:"USD",rateSource:"blue",theme:"light"};const {error:seedError}=await sb.from("business_settings").upsert({owner_id:user.id,settings:data.settings,updated_at:new Date().toISOString()},{onConflict:"owner_id"});if(seedError){notice("No se pudieron migrar las preferencias de este dispositivo: "+seedError.message,true);return;}}localStorage.setItem("gestion30_settings",JSON.stringify(data.settings));if(!settingsDirty())applySettingsToForm();applyTheme();renderPrices($("#price-search")?.value||"");renderHomePriceSearch($("#home-price-search")?.value||"");}
  function readSettingsForm() {
    const form = Object.fromEntries(Object.entries(SETTING_FIELDS).map(([id, key]) => [key, $("#" + id).value]));
    form.i30Review = form.i30Review.trim(); form.warrantyDays = Number(form.warrantyDays || 30); form.manualRate = Number(form.manualRate || 0);
    // El mensaje original se guarda vacío: así, si algún día mejora, lo recibís igual.
    if (form.messageReady.trim() === Rules.DEFAULT_MESSAGES.listo) form.messageReady = "";
    if (form.messageDelivery.trim() === Rules.DEFAULT_MESSAGES.entrega) form.messageDelivery = "";
    return form;
  }
  // Lee lo último de la nube, le aplica el cambio y guarda: así no pisa lo que se tocó en otro dispositivo.
  async function storeSettings(change) {
    const { data: userData, error: userError } = await sb.auth.getUser(); if (userError || !userData.user) throw new Error("La sesión expiró. Volvé a ingresar.");
    const { data: row, error: readError } = await sb.from("business_settings").select("settings").eq("owner_id", userData.user.id).maybeSingle(); if (readError) throw readError;
    const settings = change(row?.settings || data.settings);
    const { error } = await sb.from("business_settings").upsert({ owner_id: userData.user.id, settings, updated_at: new Date().toISOString() }, { onConflict: "owner_id" }); if (error) throw error;
    data.settings = settings; localStorage.setItem("gestion30_settings", JSON.stringify(settings));
  }
  async function saveE30Settings() {
    const form = readSettingsForm(), before = data.settingsForm;
    const stop = (section, message) => { showSettingsSection(section); notice(message, true); };
    if (form.i30Review && !/^https:\/\/\S+$/i.test(form.i30Review)) return stop("negocio", "El link de reseñas tiene que empezar con https://");
    if (form.rateSource === "manual" && form.manualRate <= 0) return stop("precios", "Ingresá una cotización manual mayor a cero.");
    if (Object.entries(form).some(([key, value]) => /^warranty(Days|_)/.test(key) && value !== "" && !(Number(value) >= 0 && Number.isInteger(Number(value))))) return stop("garantia", "La garantía va en días enteros, cero o más.");
    const unknown = Rules.unknownVariables(form.messageReady + form.messageDelivery);
    if (unknown.length) return stop("mensajes", `No existe ${unknown.join(", ")}. Corregilo o borralo antes de guardar.`);
    const button = $("#cfg-save"); button.disabled = true;
    try { await storeSettings((saved) => Rules.mergeSettings(saved, before, form)); }
    catch (error) { return notice("No se pudo guardar la configuración: " + (error.message || error), true); }
    finally { button.disabled = false; }
    applySettingsToForm(); applyTheme(); renderPrices($("#price-search")?.value || ""); renderHomePriceSearch($("#home-price-search")?.value || ""); updateBlueConversion(); renderDashboard(); renderReports();
    notice("Configuración guardada y sincronizada en la nube.");
  }
  const fold = (value) => String(value || "").toLocaleLowerCase("es-AR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const phoneKey = (value) => String(value || "").replace(/\D/g, "").slice(-10);
  // "12p", "i15PM" o "14 pro max" se entienden como el mismo modelo que figura en Precios.
  function iphoneKey(value) {
    const key = fold(value).replace(/apple|iphone/g, "").replace(/[^a-z0-9]/g, "").replace(/^i(?=\d|x)/, "").replace(/^(\d{2}|xs?)pm$/, "$1promax").replace(/^(\d{2})p$/, "$1pro").replace(/^xsm$/, "xsmax");
    return /^(\d{2}|x|xr|xs)(promax|pro|plus|mini|air|max|e)?$/.test(key) ? key : "";
  }
  function iphoneModels() {
    const models = new Map();
    data.prices.forEach((price) => { if (!["iphone", "apple"].includes(fold(price.marca || "iPhone"))) return; const key = iphoneKey(price.modelo); if (key && !models.has(key)) models.set(key, "iPhone " + String(price.modelo).replace(/^iphone\s*/i, "").trim()); });
    return models;
  }
  function tidyModel(value) { return iphoneModels().get(iphoneKey(value)) || String(value || "").trim(); }
  const androidKey = (value) => fold(value).replace(/samsung|galaxy|motorola|moto|zte|blade/g, "").replace(/[^a-z0-9]/g, "");
  const FAULT_SERVICES = [[/pantalla|modulo|display/, /pantalla/], [/bateria/, /bateria/], [/tapa|cristal trasero|vidrio trasero/, /tapa/], [/no carga|pin|flex de carga/, /flex de carga/], [/camara/, /camara/], [/placa|no enciende|reinicia/, /placa/], [/audio|parlante|auricular/, /parlante/], [/limpieza|mantenimiento/, /mantenimiento/]];
  function pricesFor(model, fault) {
    const services = FAULT_SERVICES.filter(([test]) => test.test(fold(fault))).map(([, service]) => service); if (!services.length) return [];
    const iphone = iphoneKey(model), android = androidKey(model);
    return data.prices.filter((price) => {
      if (!price.activo || !services.some((service) => service.test(fold(price.servicio)))) return false;
      if (["iphone", "apple"].includes(fold(price.marca || "iPhone"))) return Boolean(iphone) && iphoneKey(price.modelo) === iphone;
      return !iphone && android.length > 1 && String(price.modelo).split("/").some((name) => androidKey(name) === android);
    }).slice(0, 6);
  }
  function openQuickOrder(clientId = "") {
    const models = [...new Set([...iphoneModels().values()])];
    const guilds = [...new Map(data.orders.filter((x) => x.tipo === "Gremio" && x.gremio).map((x) => [fold(x.gremio), x.gremio])).values()];
    const list = (id, values) => `<datalist id="${id}">${values.map((value) => `<option value="${esc(value)}"></option>`).join("")}</datalist>`;
    const body = `<div class="quick-order">
      <input type="hidden" name="negocio" value="i30"><input type="hidden" name="tipo" id="f-tipo" value="Particular"><input type="hidden" name="cliente_id" id="f-cliente_id">
      <div class="segmented" role="group" aria-label="Tipo de cliente"><button type="button" data-order-type="Particular" aria-pressed="true">Particular</button><button type="button" data-order-type="Gremio" aria-pressed="false">Gremio</button></div>
      <div class="quick-pair">
        <div class="field" id="quick-person"><label for="f-nuevo_nombre">Cliente *</label><input id="f-nuevo_nombre" name="nuevo_nombre" autocomplete="off" autocapitalize="words" placeholder="Nombre" required></div>
        <div class="field" id="quick-guild" hidden><label for="f-gremio">Técnico o comercio *</label><input id="f-gremio" name="gremio" autocomplete="off" list="guild-names">${list("guild-names", guilds)}</div>
        <div class="field"><label for="f-nuevo_telefono">Teléfono</label><input id="f-nuevo_telefono" name="nuevo_telefono" type="tel" inputmode="tel" autocomplete="off" placeholder="11 2345-6789"></div>
      </div>
      <div id="client-matches" class="client-matches" aria-live="polite"></div>
      <div class="field"><label for="f-modelo">Equipo *</label><input id="f-modelo" name="modelo" autocomplete="off" list="phone-models" placeholder="Ej. 13 pro" required>${list("phone-models", models)}</div>
      <div class="field"><label for="f-falla">Falla o trabajo *</label><div class="fault-quick-picks" role="group" aria-label="Fallas frecuentes">${["Pantalla", "Batería", "Tapa trasera", "No carga", "Cámara", "No enciende", "Audio", "Face ID", "Software", "A revisar"].map((x) => `<button type="button" class="fault-chip" data-fault="${x}" aria-pressed="false">${x}</button>`).join("")}</div><input id="f-falla" name="falla" autocomplete="off" placeholder="Tocá una opción o escribí" required></div>
      <div id="price-matches" class="price-matches" aria-live="polite"></div>
      <div class="quick-money"><div class="field"><label for="f-total">Total</label><input id="f-total" name="total" type="number" min="0" step="any" inputmode="decimal" placeholder="Vacío: a presupuestar"></div>${selectField("Moneda", "moneda", ["ARS", "USD"], "ARS")}</div>
      <div class="quick-pair"><div class="field"><label for="f-sena">Seña</label><input id="f-sena" name="sena" type="number" min="0" step="any" inputmode="decimal" placeholder="Sin seña"></div><div id="quick-method" hidden>${selectField("Medio de la seña", "sena_medio", Rules.PAYMENT_METHODS, "Efectivo")}</div></div>
      <div id="quick-origin">${selectField("¿Cómo nos conoció?", "origen", CLIENT_ORIGINS, CLIENT_ORIGINS[0])}</div>
      <details class="order-advanced"><summary>Estado del equipo, foto y más <span>Opcional</span></summary>
        <div class="field"><label for="f-estado_ingreso">Golpes, rayas o accesorios que deja</label><textarea id="f-estado_ingreso" name="estado_ingreso"></textarea></div>
        <div class="field"><label for="f-order-photo">Foto del equipo</label><input id="f-order-photo" name="order_photo" type="file" accept="image/*" capture="environment"></div>
        <div class="quick-pair">${formField("IMEI / número de serie", "imei")}${warrantyField(Rules.warrantyFor(data.settings, ""))}</div>
        <div class="field"><label for="f-notas">Notas internas</label><textarea id="f-notas" name="notas"></textarea></div>
      </details></div>`;
    openModal("Nueva orden", "ORDEN DE TRABAJO", body, actionButtons("Cancelar", "Crear orden"));
    const form = $("#modal-form"); form.dataset.action = "create-order"; form.dataset.id = "";
    const name = $("#f-nuevo_nombre"), phone = $("#f-nuevo_telefono"), chosen = $("#f-cliente_id"), model = $("#f-modelo"), fault = $("#f-falla"), total = $("#f-total");
    const isGuild = () => $("#f-tipo").value === "Gremio";
    const showMatches = () => {
      const box = $("#client-matches"); if (isGuild()) { box.innerHTML = ""; return; }
      if (chosen.value) { box.innerHTML = '<p class="client-known">Cliente ya registrado</p>'; return; }
      const words = fold(name.value).split(/\s+/).filter(Boolean), digits = String(phone.value).replace(/\D/g, "");
      if (words.join("").length < 2 && digits.length < 4) { box.innerHTML = ""; return; }
      const found = data.clients.filter((x) => (words.join("").length >= 2 && words.every((word) => fold(x.nombre).includes(word))) || (digits.length >= 4 && String(x.telefono || "").replace(/\D/g, "").includes(digits.slice(-10)))).slice(0, 4);
      box.innerHTML = found.map((x) => `<button type="button" data-pick-client="${esc(x.id)}"><b>${esc(x.nombre)}</b><span>${esc(x.telefono || "Sin teléfono")}</span></button>`).join("");
    };
    const pickClient = (id) => { const client = data.clients.find((x) => String(x.id) === String(id)); if (!client) return; chosen.value = client.id; name.value = client.nombre; phone.value = client.telefono || ""; $("#f-origen").value = "Ya era cliente"; showMatches(); };
    const unpick = () => { if (chosen.value) { chosen.value = ""; $("#f-origen").value = CLIENT_ORIGINS[0]; } showMatches(); };
    const picked = new Set();
    const showPrices = () => {
      const rows = isGuild() ? [] : pricesFor(model.value, fault.value); [...picked].forEach((id) => { if (!rows.some((x) => String(x.id) === id)) picked.delete(id); });
      const usd = $("#f-moneda").value === "USD";
      $("#price-matches").innerHTML = rows.map((x) => { const value = usd ? getPriceUsd(x) : getPriceArs(x); return value > 0 ? `<button type="button" data-pick-price="${x.id}" aria-pressed="${picked.has(String(x.id))}"><span>${esc(x.servicio)}</span><b>${usd ? formatUSD(value) : money(value)}</b></button>` : ""; }).join("");
    };
    // La garantía sigue al tipo de trabajo hasta que la cambiás a mano.
    let warrantyTouched = false; $("#f-garantia_dias").addEventListener("change", () => { warrantyTouched = true; });
    const showWarranty = () => { if (warrantyTouched) return; const days = Rules.warrantyFor(data.settings, fault.value), field = $("#f-garantia_dias"), value = days === 0 ? "Sin garantía" : String(days); if (![...field.options].some((x) => x.value === value)) field.add(new Option(value, value)); field.value = value; };
    const applyPrices = () => { const usd = $("#f-moneda").value === "USD"; const rows = data.prices.filter((x) => picked.has(String(x.id))); if (rows.length) total.value = Math.round(rows.reduce((sum, x) => sum + (usd ? getPriceUsd(x) : getPriceArs(x)), 0) * 100) / 100; };
    name.addEventListener("input", unpick); phone.addEventListener("input", () => { if (!chosen.value) showMatches(); });
    $("#client-matches").addEventListener("click", (event) => { const button = event.target.closest("[data-pick-client]"); if (button) { pickClient(button.dataset.pickClient); model.focus(); } });
    model.addEventListener("input", showPrices); model.addEventListener("change", () => { model.value = tidyModel(model.value); showPrices(); });
    const syncChips = () => { const parts = fault.value.split(/[,;]/).map(fold); $$(".fault-chip").forEach((chip) => { const on = parts.includes(fold(chip.dataset.fault)); chip.classList.toggle("selected", on); chip.setAttribute("aria-pressed", String(on)); }); };
    $$(".fault-chip").forEach((chip) => chip.addEventListener("click", () => {
      const parts = fault.value.split(/[,;]/).map((x) => x.trim()).filter(Boolean); const at = parts.findIndex((x) => fold(x) === fold(chip.dataset.fault));
      if (at >= 0) parts.splice(at, 1); else parts.push(chip.dataset.fault); fault.value = parts.join(", "); syncChips(); showPrices(); showWarranty();
    }));
    fault.addEventListener("input", () => { syncChips(); showPrices(); showWarranty(); });
    $("#price-matches").addEventListener("click", (event) => { const button = event.target.closest("[data-pick-price]"); if (!button) return; const id = button.dataset.pickPrice; if (picked.has(id)) picked.delete(id); else picked.add(id); if (picked.size) applyPrices(); else total.value = ""; showPrices(); });
    $("#f-moneda").addEventListener("change", () => { applyPrices(); showPrices(); });
    $("#f-sena").addEventListener("input", (event) => { $("#quick-method").hidden = !(Number(event.target.value) > 0); });
    $("#f-gremio").addEventListener("change", (event) => { const last = data.orders.find((x) => x.tipo === "Gremio" && fold(x.gremio) === fold(event.target.value) && x.telefono); if (last && !phone.value) phone.value = last.telefono; });
    $$("[data-order-type]").forEach((button) => button.addEventListener("click", () => {
      $("#f-tipo").value = button.dataset.orderType; $$("[data-order-type]").forEach((x) => x.setAttribute("aria-pressed", String(x === button)));
      const guild = isGuild(); $("#quick-person").hidden = guild; $("#quick-guild").hidden = !guild; $("#quick-origin").hidden = guild; name.required = !guild; $("#f-gremio").required = guild; $("#f-origen").value = !guild && chosen.value ? "Ya era cliente" : CLIENT_ORIGINS[0];
      showMatches(); showPrices(); (guild ? $("#f-gremio") : name).focus();
    }));
    if (clientId) { pickClient(clientId); model.focus(); } else name.focus();
  }
  function openOrderForm(order = null) {
    const isEditing = Boolean(order?.id);
    if (!isEditing) return openQuickOrder(order?.cliente_id || "");
    const clientOptions = data.clients.map((client) => `<option value="${esc(client.id)}" ${String(client.id) === String(order?.cliente_id) ? "selected" : ""}>${esc(client.nombre)}${client.telefono ? ` · ${esc(client.telefono)}` : ""}</option>`).join("");
    const body = `<div class="form-grid order-form-grid">
      ${!isEditing ? selectField("Tipo de trabajo", "tipo", ["Particular", "Gremio"], "Particular") : ""}
      <input type="hidden" name="negocio" value="i30">
      ${selectField("Moneda del trabajo", "moneda", ["ARS", "USD"], order?.moneda || "ARS")}
      ${isEditing ? selectField("Estado", "estado", Rules.ORDER_STATES, order?.estado || "Recibido", "span-2") : ""}
      <div class="field span-2" id="client-picker-wrap"><label for="f-cliente_id">Cliente *</label>
        <select id="f-cliente_id" name="cliente_id"><option value="">${order && !order.cliente_id && order.cliente ? `${esc(order.cliente)} · sin ficha` : "Elegí un cliente existente"}</option>${clientOptions}</select>
        <button type="button" class="button quick-client-button" id="quick-client-toggle">＋ Alta rápida de cliente</button>
      </div>
      <div class="field span-2" id="quick-client-fields" hidden>
        <label>Nuevo cliente</label>
        ${formField("Nombre / comercio *", "nuevo_nombre")}
        ${formField("Teléfono", "nuevo_telefono", "", "tel")}
        ${formField("Email (opcional)", "nuevo_email", "", "email")}
        <p class="quick-client-hint">El cliente se guarda automáticamente al crear la orden.</p>
        <div class="quick-client-actions"><button type="button" class="button" id="quick-client-cancel">Cancelar</button></div>
      </div>
      <div class="field span-2" id="guild-name-wrap" hidden>${formField("Técnico / comercio *", "gremio", order?.gremio || "")}${formField("Teléfono del gremio", "gremio_telefono", order?.telefono || "", "tel")}</div>
      ${selectField("¿Cómo nos conoció?", "origen", CLIENT_ORIGINS, order?.origen || CLIENT_ORIGINS[0])}
      ${formField("Modelo del equipo *", "modelo", order?.modelo || "")}
      ${formField("Total acordado ($)", "total", order?.total ?? "", "number", "span-2")}
      <div class="field span-2"><label for="f-falla">Falla / trabajo solicitado *</label><textarea id="f-falla" name="falla" required>${esc(order?.falla || "")}</textarea><div class="fault-quick-picks" aria-label="Fallas frecuentes">${["Pantalla","Batería","No carga","Pin de carga","Cámara","Face ID","Audio","No enciende","Se reinicia","Software","Otro"].map(x=>`<button type="button" class="fault-chip" data-fault="${x}">${x}</button>`).join("")}</div></div>
      <div class="field span-2"><label for="f-estado_ingreso">Observaciones de recepción <span class="muted">· opcional</span></label><textarea id="f-estado_ingreso" name="estado_ingreso" placeholder="Golpes, rayas o accesorios que deja...">${esc(order?.estado_ingreso || "")}</textarea></div>
      ${!isEditing ? '<div class="field span-2 reception-photo-field"><label for="f-order-photo">Foto del equipo · opcional</label><input id="f-order-photo" name="order_photo" type="file" accept="image/*" capture="environment"><small>Se comprime antes de guardarse para ocupar poco espacio.</small></div>' : ""}
      ${!isEditing ? formField("Seña inicial ($)", "sena", "0", "number") + selectField("Medio de la seña", "sena_medio", Rules.PAYMENT_METHODS, "Efectivo") : ""}
      <details class="order-advanced span-2">
        <summary>Datos adicionales <span>Opcionales</span></summary>
        <div class="form-grid">
          ${formField("IMEI / número de serie", "imei", order?.imei || "")}
          ${warrantyField(order?.garantia_dias == null ? 30 : order.garantia_dias)}
          <div class="field span-2"><label for="f-notas">Notas internas</label><textarea id="f-notas" name="notas">${esc(order?.notas || "")}</textarea></div>
        </div>
      </details>
    </div>`;
    openModal(isEditing ? `Editar orden #${order.id}` : "Nueva orden", "ORDEN DE TRABAJO", body, actionButtons("Cancelar", isEditing ? "Guardar cambios" : "Crear orden"));
    $("#modal-form").dataset.action = isEditing ? "update-order" : "create-order";
    $("#modal-form").dataset.id = isEditing ? order.id : "";
    $$(".fault-chip").forEach((button) => button.addEventListener("click", () => {
      const field=$("#f-falla"); const value=button.dataset.fault;
      const parts=field.value.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean);
      if(!parts.some(x=>x.toLocaleLowerCase("es-AR")===value.toLocaleLowerCase("es-AR"))) parts.push(value);
      field.value=parts.join(", "); field.focus(); button.classList.add("selected");
    }));
    const type = $("#f-tipo");
    const keepsLooseClient = Boolean(isEditing && !order.cliente_id && order.cliente); // orden vieja, sin ficha de cliente
    const toggleType = () => {
      const guild = (type?.value || order?.tipo || "Particular") === "Gremio";
      $("#guild-name-wrap").hidden = !guild;
      $("#f-gremio")?.toggleAttribute("required", guild);
      $("#client-picker-wrap").hidden = guild;
      $("#quick-client-fields").hidden = true;
      $("#quick-client-toggle").hidden = false;
      $("#f-cliente_id").disabled = false;
      $("#f-nuevo_nombre").required = false;
      $("#f-cliente_id").required = !guild && !keepsLooseClient;
    };
    type?.addEventListener("change", toggleType);
    toggleType();
    $("#quick-client-toggle")?.addEventListener("click", () => {
      $("#quick-client-fields").hidden = false;
      $("#quick-client-toggle").hidden = true;
      $("#f-cliente_id").required = false;
      $("#f-cliente_id").disabled = true;
      $("#f-nuevo_nombre").required = true;
      $("#f-nuevo_nombre").focus();
    });
    $("#quick-client-cancel")?.addEventListener("click", () => {
      $("#quick-client-fields").hidden = true;
      $("#quick-client-toggle").hidden = false;
      $("#f-cliente_id").disabled = false;
      $("#f-cliente_id").required = !keepsLooseClient && !((type?.value || order?.tipo || "Particular") === "Gremio");
      $("#f-nuevo_nombre").required = false;
    });
  }
  function openPriceForm(price = null) {
    const rate=getBlueRate(), arsMode=data.settings.currencyMode==="ARS";
    const initial=arsMode?(price?getPriceArs(price):""):(price?.precio_usd!=null?Number(price.precio_usd):(rate>0?Number(price?.precio||0)/rate:""));
    const field=arsMode?"precio_ars":"precio_usd", label=arsMode?"Precio base (ARS) *":"Precio base (USD) *";
    const body=`<div class="form-grid">${formField("Marca","marca",price?.marca||"iPhone")}${formField("Modelo *","modelo",price?.modelo||"")} ${formField("Reparación *","servicio",price?.servicio||"")} ${formField(label,field,initial,"number")}<div class="field span-2 price-usd-preview" id="price-usd-preview"></div><p class="muted span-2">Se guarda con equivalencia en USD y se convierte usando la cotización elegida en Configuración. Los importes históricos de órdenes no cambian.</p></div>`;
    openModal(price?"Editar tarifa":"Agregar tarifa","LISTA DE PRECIOS · "+(arsMode?"ARS":"USD"),body,actionButtons());
    $("#modal-form").dataset.action="save-price"; $("#modal-form").dataset.id=price?.id||"";
    const input=$("#f-"+field); input.step="0.01"; input.min="0";
    const updatePreview=()=>{const value=Number(input.value),currentRate=getBlueRate(),usd=arsMode?(currentRate>0?value/currentRate:0):value,ars=arsMode?value:Math.round(value*currentRate);$("#price-usd-preview").textContent=input.value!==""&&value>=0&&currentRate>0?formatUSD(usd)+" × "+money(currentRate)+" = "+money(ars):"Ingresá una cotización válida en Configuración o esperá la cotización automática.";};
    input.addEventListener("input",updatePreview); updatePreview();
  }

  async function openOrder(orderId) {
    let order = data.orders.find((row) => String(row.id) === String(orderId)) || data.trash.find((row) => String(row.id) === String(orderId));
    if (!order) {
      const result = await sb.from("ordenes").select("*,clientes(id,nombre,telefono)").eq("id", orderId).maybeSingle();
      if (result.error) return notice(result.error.message, true);
      order = result.data;
    }
    if (!order) return;
    data.currentOrder = order;
    const [{ data: history, error: historyError }, { data: payments, error: paymentsError }, { data: parts, error: partsError }] = await Promise.all([
      sb.from("orden_historial").select("id,evento,detalle,creado").eq("orden_id", order.id).order("creado", { ascending: false }).limit(100),
      sb.from("pagos").select("*").eq("orden_id", order.id).order("creado", { ascending: false }),
      sb.from("orden_repuestos").select("id,item_id,descripcion,cantidad,costo_unitario").eq("orden_id", order.id).order("id"),
    ]);
    if (historyError || paymentsError || partsError) return notice(`No se pudo cargar el historial: ${(historyError || paymentsError || partsError).message}`, true);
    const due = Rules.balance({ ...order, pagos: payments || [] });
    const stateOptions = Rules.ORDER_STATES.map((state) => `<option value="${esc(state)}" ${state === order.estado ? "selected" : ""}>${esc(state)}</option>`).join("");
    const body = `<div class="detail-grid"><div class="detail-item"><small>Cliente</small><b>${esc(order.clientes?.nombre || order.cliente || order.gremio || "Sin nombre")}</b></div><div class="detail-item"><small>Equipo</small><b>${esc(order.modelo)}</b></div><div class="detail-item"><small>Falla / trabajo</small><b>${esc(order.falla || "—")}</b></div><div class="detail-item"><small>Estado</small><span class="state-pill ${stateClass(order.estado)}">${esc(order.estado)}</span></div><div class="detail-item detail-money"><small>Total</small><b>${orderMoney(order.total, order)}</b></div><div class="detail-item detail-money${due > 0 ? " is-due" : ""}"><small>Saldo</small><b>${orderMoney(due, order)}</b></div><div class="detail-item"><small>Teléfono</small><b>${esc(order.telefono || order.clientes?.telefono || "—")}</b></div><div class="detail-item"><small>Creada</small><b>${date(order.creada)}</b></div>${order.imei ? `<div class="detail-item"><small>IMEI / serie</small><b>${esc(order.imei)}</b></div>` : ""}</div>${due > 0 ? `<div class="quick-actions"><button class="button primary" data-payment="${order.id}" data-balance="${due}">＋ Registrar pago / seña</button></div>` : ""}<div class="field state-editor"><label for="detail-state">Cambiar estado</label><select id="detail-state">${stateOptions}</select><button class="button primary" type="button" data-update-state="${order.id}">Guardar estado</button></div><div class="action-tiles"><button class="action-tile whatsapp-action" type="button" data-whatsapp-order="${order.id}">${icon("chat")}WhatsApp</button>${order.estado === "Entregado" ? `<button class="action-tile" type="button" data-delivery-message="${order.id}">${icon("send")}Mensaje de entrega</button>` : ""}<button class="action-tile" type="button" data-edit-order="${order.id}">${icon("edit")}Editar orden</button><button class="action-tile" type="button" data-add-part="${order.id}">${icon("part")}Agregar repuesto</button><button class="action-tile" type="button" data-costs="${order.id}">${icon("cost")}Otros costos</button><button class="action-tile" type="button" data-ticket="${order.id}" data-ticket-type="recepcion">${icon("print")}Imprimir recepción</button><button class="action-tile" type="button" data-ticket="${order.id}" data-ticket-type="entrega">${icon("done")}Imprimir entrega</button></div><h3 class="section-title">Fotos</h3><div id="order-photos" class="photo-groups"><p class="muted">Cargando fotos…</p></div><h3 class="section-title">Repuestos usados</h3>${(parts || []).map((part) => `<div class="payment-row"><span>${esc(part.descripcion)}${Number(part.cantidad) > 1 ? ` × ${Number(part.cantidad)}` : ""} · ${part.item_id ? "del stock" : "comprado"}</span><span class="part-cost"><b>${money(Number(part.costo_unitario) * Number(part.cantidad))}</b><button class="icon-button" type="button" data-remove-part="${part.id}" aria-label="Quitar ${esc(part.descripcion)}">×</button></span></div>`).join("") || `<p class="muted">Todavía no cargaste repuestos.</p>`}<h3 class="section-title">Pagos registrados</h3>${(payments || []).map((payment) => `<div class="payment-row"><span>${date(payment.creado)} · ${esc(payment.medio || "Efectivo")}${payment.cobrado_ars ? `<small>Recibiste ${money(payment.cobrado_ars)} a ${money(payment.cotizacion)} por dólar</small>` : ""}</span><b>${orderMoney(payment.importe, order)}</b></div>`).join("") || `<p class="muted">Todavía no hay pagos registrados.</p>`}<h3 class="section-title">Historial de la reparación</h3>${(history || []).map((entry) => `<div class="history-item"><b>${esc(entry.evento)}</b>${entry.detalle ? ` · ${esc(entry.detalle)}` : ""}<small>${date(entry.creado)}</small></div>`).join("") || `<p class="muted">Sin eventos de historial.</p>`}<div class="detail-foot">${order.borrada ? `<button class="button" type="button" data-restore="${order.id}">Restaurar</button>` : `<button class="button danger" type="button" data-trash="${order.id}">Enviar a papelera</button>`}</div>`;
    openModal(`Orden #${order.id}`, "DETALLE DE REPARACIÓN", body, `<button class="button" type="button" data-close>Cerrar</button>`);
    $("#modal-form").dataset.action = "dismiss";
    showOrderPhotos(order);
  }
  const orderRow = (x, detail, value) => `<button type="button" class="drill-row" data-open-order="${x.id}"><span><b>#${x.id} · ${esc(x.modelo || "Equipo")}</b><small>${detail}</small></span>${value ? `<b class="money">${value}</b>` : ""}</button>`;
  const phoneRow = (x) => { const sale = x.vendido ? Rules.phoneSale(x) : null; return `<button type="button" class="drill-row" data-phone="${x.id}"><span><b>${esc(Rules.phoneName(x))}</b><small>${sale ? `Vendido el ${shortDay(x.vendido)} · ${esc(x.cliente)}${dueText(sale)}` : "Disponible"}</small></span><b class="money">${sale ? orderMoney(x.venta_precio, x.venta_moneda) : Number(x.precio) > 0 ? orderMoney(x.precio, x.precio_moneda) : ""}</b></button>`; };
  const dueText = (x) => Rules.isVoid(x) ? "" : Rules.balance(x) > 0 ? ` · debe ${orderMoney(Rules.balance(x), x)}` : Number(x.total) > 0 ? " · pagado" : "";
  async function openClient(clientId) {
    const client = data.clients.find((row) => String(row.id) === String(clientId)); if (!client) return;
    const { data: linked, error } = await sb.from("ordenes").select("*,pagos(id,importe,medio,creado)").eq("cliente_id", client.id).eq("negocio", "i30").order("creada", { ascending: false }).limit(1000);
    if (error) return notice(`No se pudo cargar el historial del cliente: ${error.message}`, true);
    const orders = linked || [], bought = data.phones.filter((x) => x.vendido && String(x.cliente_id) === String(client.id)), s = Rules.customerSummary(orders, new Date()), b = Rules.customerSummary(bought.map(Rules.phoneSale), new Date()), add = (one, two) => ({ ars: one.ars + two.ars, usd: one.usd + two.usd }), trashed = orders.filter((x) => x.borrada);
    const device = (x) => `<div class="device"><p><b>${esc(x.model)}</b>${x.imei ? ` <span class="muted">IMEI ${esc(x.imei)}</span>` : ""}</p>${x.orders.map((o) => orderRow(o, `${esc(o.falla || "Sin detalle")} · ${esc(o.estado)}${dueText(o)}<br>${date(o.creada)}`, orderMoney(o.total, o))).join("")}</div>`;
    const body = `<div class="detail-grid"><div class="detail-item"><small>Teléfono</small><b>${esc(client.telefono || "—")}</b></div><div class="detail-item"><small>Email</small><b>${esc(client.email || "—")}</b></div><div class="detail-item"><small>Pagó en total</small><b>${formatCashSums(add(s.spent, b.spent))}</b></div><div class="detail-item"><small>Saldo pendiente</small><b>${formatCashSums(add(s.owed, b.owed))}</b></div></div><p>${esc(client.notas || "Sin notas")}</p>
      <div class="quick-actions"><button class="button" type="button" data-edit-client="${esc(client.id)}">Editar cliente</button><button class="button primary" type="button" data-client-new-order="${esc(client.id)}">＋ Crear orden</button></div>
      <h3 class="section-title">Garantías vigentes</h3>${s.warranties.map((x) => orderRow(x.order, esc(x.order.falla || "Trabajo realizado"), `hasta el ${shortDay(x.until)}`)).join("") + b.warranties.map((x) => `<button type="button" class="drill-row" data-phone="${x.order.id}"><span><b>${esc(x.order.concepto)}</b><small>iPhone comprado</small></span><b class="money">hasta el ${shortDay(x.until)}</b></button>`).join("") || '<p class="muted">No tiene garantías vigentes.</p>'}
      ${bought.length ? `<h3 class="section-title">iPhones que compró</h3>${bought.map(phoneRow).join("")}` : ""}<h3 class="section-title">Equipos</h3>${s.devices.map(device).join("") || '<p class="muted">Este cliente todavía no tiene órdenes.</p>'}${trashed.length ? `<h3 class="section-title">En papelera</h3>${trashed.map((o) => orderRow(o, date(o.creada), "")).join("")}` : ""}`;
    openModal(client.nombre, "CLIENTE E HISTORIAL", body, `<button class="button" type="button" data-close>Cerrar</button>`);
    $("#modal-form").dataset.action = "dismiss";
  }
  // ---- Cuenta corriente del gremio ----
  const findGuild = (key) => Rules.guildAccounts(data.orders).find((x) => x.key === key);
  function openGuild(key) {
    const account = findGuild(key); if (!account) return;
    const shop = account.owing.filter((x) => x.estado !== "Entregado"), owing = new Set(account.owing), settled = account.rows.filter((x) => !owing.has(x)).sort((a, b) => Number(b.id) - Number(a.id));
    const payments = account.rows.flatMap((x) => (x.pagos || []).map((p) => ({ ...p, order: x }))).sort((a, b) => new Date(b.creado) - new Date(a.creado));
    const section = (title, rows, row, empty = "") => rows.length || empty ? `<h3 class="section-title">${title}</h3>${rows.map(row).join("") || `<p class="muted">${empty}</p>`}` : "";
    const owed = (x) => orderRow(x, `${esc(x.falla || "Sin detalle")} · ${x.estado === "Entregado" ? `entregado el ${shortDay(Rules.deliveredAt(x))}` : esc(x.estado)}${Rules.paid(x) ? `<br>Pagó ${orderMoney(Rules.paid(x), x)} de ${orderMoney(x.total, x)}` : ""}`, orderMoney(Rules.balance(x), x));
    openModal(account.name, "CUENTA CORRIENTE", `<div class="detail-grid"><div class="detail-item"><small>Debe por equipos entregados</small><b>${formatCashSums(account.owed)}</b></div><div class="detail-item"><small>Por cobrar, en el taller</small><b>${formatCashSums(account.inShop)}</b></div></div>
      ${account.owing.length ? `<div class="quick-actions"><button class="button primary" type="button" data-guild-pay="${esc(account.key)}">＋ Registrar cobro</button></div>` : ""}
      ${section("Entregados sin pagar", account.delivered, owed, "No debe equipos entregados.")}${section("En el taller", shop, owed)}
      ${section("Últimos pagos", payments.slice(0, 20), (p) => `<div class="payment-row"><span>${shortDay(p.creado)} · orden #${p.order.id} · ${esc(p.medio || "Efectivo")}</span><b>${orderMoney(p.importe, p.order)}</b></div>`)}
      ${section("Sin saldo", settled, (x) => orderRow(x, `${esc(x.falla || "Sin detalle")} · ${esc(x.estado)} · ${shortDay(x.creada)}`, orderMoney(x.total, x)))}`, '<button class="button" type="button" data-close>Cerrar</button>');
    $("#modal-form").dataset.action = "dismiss";
  }
  function openGuildPayment(key) {
    const account = findGuild(key); if (!account?.owing.length) return;
    const currencies = [...new Set(account.owing.map((x) => x.moneda || "ARS"))], first = (account.delivered[0] || account.owing[0]).moneda || "ARS";
    const body = `${currencies.length > 1 ? `<div class="segmented" role="group" aria-label="Moneda del cobro">${["ARS", "USD"].map((x) => `<button type="button" data-guild-currency="${x}">${x === "USD" ? "Equipos en dólares" : "Equipos en pesos"}</button>`).join("")}</div>` : ""}<div id="guild-orders"></div>
      <div class="quick-pair">${formField("Importe recibido *", "importe", "", "number")}${selectField("Medio de pago", "medio", Rules.PAYMENT_METHODS, "Efectivo")}</div><div id="guild-split" aria-live="polite"></div>`;
    openModal("Registrar cobro", account.name.toUpperCase(), body, actionButtons("Cancelar", "Registrar cobro"));
    const form = $("#modal-form"), field = $("#f-importe"); form.dataset.action = "guild-payment"; form.dataset.id = key; field.step = "any"; field.min = "0"; field.inputMode = "decimal";
    const chosen = () => { const ids = new Set($$("#guild-orders input:checked").map((x) => x.value)); return account.owing.filter((x) => ids.has(String(x.id))); };
    const showSplit = () => {
      let text; try { const parts = Rules.splitPayment(chosen(), field.value); text = `<p class="muted">Se anota en ${parts.length === 1 ? "1 orden" : `${parts.length} órdenes`}, empezando por la más vieja:</p>${parts.map((x) => `<div class="payment-row"><span>#${x.order.id} · ${esc(x.order.modelo || "Equipo")}${x.importe < Rules.balance(x.order) ? " · queda con saldo" : ""}</span><b>${orderMoney(x.importe, x.order)}</b></div>`).join("")}`; }
      catch (error) { text = `<p class="muted">${esc(error.message)}</p>`; }
      $("#guild-split").innerHTML = text;
    };
    const total = () => { const sums = currencySums(chosen(), Rules.balance); field.value = Math.round((sums.ars + sums.usd) * 100) / 100 || ""; showSplit(); };
    const setCurrency = (currency) => {
      $$("[data-guild-currency]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.guildCurrency === currency)));
      $("#guild-orders").innerHTML = account.owing.filter((x) => (x.moneda || "ARS") === currency).map((x) => `<label class="check-row"><input type="checkbox" value="${x.id}" ${x.estado === "Entregado" ? "checked" : ""}><span><b>#${x.id} · ${esc(x.modelo || "Equipo")}</b><small>${x.estado === "Entregado" ? `Entregado el ${shortDay(Rules.deliveredAt(x))}` : esc(x.estado)}</small></span><b class="money">${orderMoney(Rules.balance(x), x)}</b></label>`).join("");
      $("#modal-body label[for=f-importe]").textContent = `Importe recibido (${currency === "USD" ? "US$" : "$"}) *`; total();
    };
    $("#guild-orders").addEventListener("change", total); field.addEventListener("input", showSplit);
    $$("[data-guild-currency]").forEach((x) => x.addEventListener("click", () => { if (!data.attempt) setCurrency(x.dataset.guildCurrency); }));
    form._guildOrders = chosen; setCurrency(first);
  }

  // ---- iPhones para vender ----
  // Necesita la migración 20270102. Si todavía no se aplicó, la sección no aparece.
  const PHONE_WARRANTY_TERMS = "Cubre fallas de funcionamiento del equipo. No cubre golpes, humedad, pantalla o tapa rotas, desgaste de la batería, bloqueos de cuenta ni equipos abiertos por otro técnico.";
  const phoneColumn = (currency) => currency === "USD" ? "US$" : "$";
  const findPhone = (id) => data.phones.find((x) => String(x.id) === String(id));
  const phoneSales = () => data.phones.filter((x) => x.vendido).map(Rules.phoneSale);
  async function loadPhones() {
    const { data: rows, error } = await fetchPages(() => sb.from("equipos").select("*,equipo_pagos(*)").is("borrado", null).order("creado", { ascending: false }).order("id", { ascending: false }));
    if (error && ["PGRST205", "42P01"].includes(error.code)) { data.phonesOn = false; return []; }
    if (error) throw error;
    data.phonesOn = true; return rows;
  }
  // Los presupuestos necesitan la migración 20270104. Sin ella, no aparecen.
  async function loadQuotes() {
    const { data: rows, error } = await fetchPages(() => sb.from("presupuestos").select("*").is("borrado", null).order("creado", { ascending: false }).order("id", { ascending: false }));
    if (error && ["PGRST205", "42P01"].includes(error.code)) { data.quotesOn = false; return []; }
    if (error) throw error;
    data.quotesOn = true; return rows;
  }
  const phoneTags = (x) => [x.condicion, x.bateria ? `Batería ${x.bateria}%` : "", x.origen === "Parte de pago" ? "Parte de pago" : ""].filter(Boolean).join(" · ");
  function renderPhones() {
    $$("[data-view=iphones],#sell-phone").forEach((x) => { x.hidden = !data.phonesOn; }); if (!data.phonesOn) return;
    const available = data.phones.filter((x) => !x.vendido), sold = data.phones.filter((x) => x.vendido).sort((a, b) => new Date(b.vendido) - new Date(a.vendido)), showSold = data.phoneTab === "vendidos", showQuotes = data.quotesOn && data.phoneTab === "presupuestos";
    $("#phones-count").textContent = available.length; const invested = currencySums(available.map((x) => ({ ...x, moneda: x.costo_moneda })), (x) => x.costo); $("#phones-value").textContent = invested.ars ? formatCashSums(invested) : formatUSD(invested.usd);
    $("#phones-sold").textContent = sold.filter((x) => new Date(x.vendido) >= monthStart()).length;
    $$("[data-phone-tab]").forEach((x) => { const on = x.dataset.phoneTab === (showQuotes ? "presupuestos" : showSold ? "vendidos" : "disponibles"); x.classList.toggle("active", on); x.setAttribute("aria-pressed", String(on)); });
    $$("[data-phone-tab=presupuestos],#quote-add").forEach((x) => { x.hidden = !data.quotesOn; }); $("#quote-add").classList.toggle("primary", showQuotes); $("#phone-add").classList.toggle("primary", !showQuotes);
    $("#phones-copy").hidden = showSold || showQuotes || !available.some((x) => Number(x.precio) > 0);
    const row = (x) => {
      const sale = x.vendido ? Rules.phoneSale(x) : null, due = sale ? Rules.balance(sale) : 0;
      return `<article class="order-row"><button type="button" class="row-main phone-open" data-phone="${x.id}"><b>${esc(Rules.phoneName(x))}</b><small>${sale ? `${esc(x.cliente)} · ${shortDay(x.vendido)}` : esc(phoneTags(x))}</small></button>${due > 0 ? `<span class="state-pill pending">Debe ${orderMoney(due, sale)}</span>` : ""}<b class="money">${sale ? orderMoney(x.venta_precio, x.venta_moneda) : Number(x.precio) > 0 ? orderMoney(x.precio, x.precio_moneda) : "Sin precio"}</b>${sale ? "" : `<button class="button" type="button" data-phone-sell="${x.id}">Vender</button>`}</article>`;
    };
    if (showQuotes) { $("#phones-list").innerHTML = data.quotes.map(quoteRow).join("") || emptyState("quotes", "Todavía no hiciste ningún presupuesto."); return; }
    $("#phones-list").innerHTML = (showSold ? sold : available).map(row).join("") || emptyState("phones", showSold ? "Todavía no vendiste ningún iPhone." : "No hay iPhones para vender. Cargá el primero.");
  }
  const currencyField = (label, name, selected) => `<div class="field"><label for="f-${name}">${label}</label><select id="f-${name}" name="${name}"><option value="USD" ${selected === "USD" ? "selected" : ""}>Dólares</option><option value="ARS" ${selected === "ARS" ? "selected" : ""}>Pesos</option></select></div>`;
  const decimalFields = () => $$("#modal-body input[type=number]").forEach((x) => { x.step = "any"; x.min = "0"; x.inputMode = "decimal"; });
  const modelList = () => `<datalist id="phone-models">${[...new Set([...iphoneModels().values()])].map((x) => `<option value="${esc(/^iphone/i.test(x) ? x : `iPhone ${x}`)}"></option>`).join("")}</datalist>`;
  const phoneModel = (value) => { const tidy = tidyModel(value); if (!iphoneKey(value)) return tidy; const name = tidy.replace(/^iphone\s*/i, "").replace(/\b(pro|max|plus|air)\b/gi, (x) => x[0].toUpperCase() + x.slice(1).toLowerCase()).replace(/^(xr|xs|x)\b/i, (x) => x.toUpperCase()); return `iPhone ${name}`; };
  // Colores y capacidades de fábrica como botones: se toca uno o se escribe otro.
  function bindPhoneOptions(modelId, fieldId, label, optionsFor) {
    const model = $(`#${modelId}`), field = $(`#${fieldId}`), same = (one, two) => fold(one).replace(/\s/g, "") === fold(two).replace(/\s/g, ""), box = document.createElement("div"); let picked = "", shown = null; box.className = "fault-quick-picks"; box.setAttribute("role", "group"); box.setAttribute("aria-label", label); field.after(box);
    const mark = () => $$("button", box).forEach((x) => { const on = same(x.textContent, field.value); x.classList.toggle("selected", on); x.setAttribute("aria-pressed", String(on)); });
    const show = () => {
      // Sin cambios no se redibuja: al salir de Modelo tocando un botón, ese toque se perdería.
      const options = optionsFor(model.value); if (options.join() === shown) return; shown = options.join();
      // Si cambia el modelo, no queda elegido algo que ese modelo no tiene. Lo escrito a mano se respeta.
      if (picked && options.length && field.value === picked && !options.includes(picked)) field.value = picked = "";
      box.hidden = !options.length; box.innerHTML = options.map((x) => `<button type="button" class="fault-chip">${esc(x)}</button>`).join(""); mark();
    };
    box.addEventListener("click", (event) => { const button = event.target.closest("button"); if (!button) return; picked = field.value = same(field.value, button.textContent) ? "" : button.textContent; data.modalDirty = true; mark(); });
    model.addEventListener("input", show); model.addEventListener("change", show); field.addEventListener("input", mark); show();
  }
  function openPhoneForm(phone = null, quote = null) {
    const x = phone || (quote ? { ...quote, notas: "", costo_moneda: quote.moneda, precio_moneda: quote.moneda } : {}), taken = x.origen === "Parte de pago";
    openModal(phone ? "Editar iPhone" : quote ? "Cargar el iPhone que conseguiste" : "Cargar iPhone", quote ? `PRESUPUESTO #${quote.id} · PASO 1 DE 2` : "IPHONES", `${quote ? '<p class="muted">Revisá el costo y completá batería e IMEI. Después pasás a la venta.</p>' : ""}<div class="form-grid">${formField("Modelo *", "modelo", x.modelo || "")}${formField("Capacidad", "capacidad", x.capacidad || "")}${formField("Color", "color", x.color || "")}${selectField("Estado", "condicion", ["Usado", "Nuevo"], x.condicion || "Usado")}${formField("Batería (%)", "bateria", x.bateria ?? "", "number")}${formField("IMEI", "imei", x.imei || "")}
      ${formField(taken ? "Lo tomaste en" : "Te costó *", "costo", x.costo ?? "", "number")}${currencyField("Moneda del costo", "costo_moneda", x.costo_moneda || "USD")}${formField("Precio de venta *", "precio", phone && !Number(x.precio) ? "" : x.precio ?? "", "number")}${currencyField("Moneda del precio", "precio_moneda", x.precio_moneda || "USD")}
      <div class="field span-2"><label for="f-detalles">Detalles que puede ver el cliente</label><textarea id="f-detalles" name="detalles" placeholder="Ej. marca leve en el borde, con caja y cable">${esc(x.detalles || "")}</textarea></div><div class="field span-2"><label for="f-notas">Notas internas</label><textarea id="f-notas" name="notas">${esc(x.notas || "")}</textarea></div>
      ${phone ? "" : `<label class="check-row span-2"><input type="checkbox" name="en_caja" id="f-en_caja" checked><span><b>Anotar la compra en Caja</b><small>Destildalo si ya lo tenías o si ya anotaste esa salida.</small></span></label>${selectField("¿Cómo lo pagaste?", "medio", Rules.PAYMENT_METHODS, "Efectivo", "span-2")}`}</div>${modelList()}`, actionButtons("Cancelar", quote ? "Guardar y seguir" : "Guardar"));
    const form = $("#modal-form"); form._quote = quote; form.dataset.action = "save-phone"; form.dataset.id = phone?.id || ""; decimalFields();
    $("#f-modelo").setAttribute("list", "phone-models"); bindPhoneOptions("f-modelo", "f-capacidad", "Capacidades de fábrica", Rules.phoneStorage); bindPhoneOptions("f-modelo", "f-color", "Colores de fábrica", Rules.phoneColors); $("#f-capacidad").placeholder = "Ej. 128 GB"; $("#f-bateria").inputMode = $("#f-imei").inputMode = "numeric";
    if (taken) { $("#f-costo").readOnly = true; $("#f-costo_moneda").closest(".field").hidden = true; }
    $("#f-en_caja")?.addEventListener("change", (event) => { $("#f-medio").closest(".field").hidden = !event.target.checked; });
  }
  // Campos de cobro, iguales al vender y al cobrar un saldo.
  function phonePayFields(currency, rate) { return `${currencyField("Te paga en", "cobro_moneda", currency)}${formField("Cobrás ahora", "cobrado", "", "number")}${formField("Cotización usada ($)", "cotizacion", rate || "", "number")}${selectField("Medio de pago", "medio", Rules.PAYMENT_METHODS, "Efectivo")}<p class="muted span-2" id="phone-hint" aria-live="polite"></p>`; }
  function bindPhonePay(state, force = () => false) {
    const field = $("#f-cobrado"), rate = $("#f-cotizacion"); let typed = false;
    const show = () => {
      const { currency, due } = state(), paying = $("#f-cobro_moneda").value, crossed = paying !== currency, price = Number(rate.value);
      rate.closest(".field").hidden = !crossed && !force();
      if (!typed) field.value = !(due > 0) ? "" : !crossed ? due : price > 0 ? (currency === "USD" ? Math.round(due * price) : Math.round(due / price * 100) / 100) : "";
      let text; try { const part = Number(field.value) > 0 ? Rules.phonePayment({ cobrado: field.value, moneda: paying, cotizacion: rate.value, medio: $("#f-medio").value }, currency, due).importe : 0, left = Math.round((due - part) * 100) / 100; text = `Falta pagar ${orderMoney(due, currency)}.${part && crossed ? ` Se descuentan ${orderMoney(part, currency)}.` : ""} ${left > 0 ? `Queda debiendo ${orderMoney(left, currency)}. Si te paga con dos medios, cargá el otro después con Registrar cobro.` : "Queda todo pago."}`; } catch (error) { text = error.message; }
      $("#phone-hint").textContent = text;
    };
    field.addEventListener("input", () => { typed = field.value !== ""; show(); }); rate.addEventListener("input", show);
    $("#f-cobro_moneda").addEventListener("change", () => { typed = false; show(); }); show(); return () => { typed = false; show(); };
  }
  function openPhoneSale(id, quote = null) {
    const phone = findPhone(id); if (!phone || phone.vendido) return;
    const last = data.phones.filter((x) => x.vendido && x.garantia_condiciones).sort((a, b) => new Date(b.vendido) - new Date(a.vendido))[0];
    openModal(`Vender ${Rules.phoneName(phone)}`, quote ? `PRESUPUESTO #${quote.id}` : "IPHONES", `<input type="hidden" name="cliente_id" id="f-cliente_id"><h3 class="section-title">Cliente</h3><div class="form-grid">${formField("Nombre *", "cliente")}${formField("Teléfono", "telefono", "", "tel")}</div><div id="phone-clients" class="quick-actions" aria-live="polite" hidden></div>
      <h3 class="section-title">Precio y garantía</h3><div class="form-grid">${formField("Precio final *", "precio", Number(phone.precio) || "", "number")}${currencyField("Moneda", "moneda", phone.precio_moneda)}${warrantyField(quote ? quote.garantia_dias : 30)}<div class="field span-2"><label for="f-garantia_condiciones">Condiciones de la garantía</label><textarea id="f-garantia_condiciones" name="garantia_condiciones">${esc(last?.garantia_condiciones || PHONE_WARRANTY_TERMS)}</textarea></div></div>
      <label class="check-row"><input type="checkbox" name="toma" id="f-toma"><span><b>Tomás un equipo en parte de pago</b><small>Entra solo a tu lista, con ese valor como costo.</small></span></label>
      <div id="phone-taken" class="form-grid" hidden>${formField("Modelo *", "toma_modelo")}${formField("Lo tomás en *", "toma_valor", "", "number")}${formField("Capacidad", "toma_capacidad")}${formField("Color", "toma_color")}${formField("Batería (%)", "toma_bateria", "", "number")}${formField("IMEI", "toma_imei")}</div>
      <h3 class="section-title">Cobro</h3><div class="form-grid">${phonePayFields(phone.precio_moneda, getBlueRate())}</div>${modelList()}`, actionButtons("Cancelar", "Registrar venta"));
    const form = $("#modal-form"); form._quote = quote; form.dataset.action = "sell-phone"; form.dataset.id = id; decimalFields(); $("#f-toma_modelo").setAttribute("list", "phone-models"); bindPhoneOptions("f-toma_modelo", "f-toma_capacidad", "Capacidades de fábrica", Rules.phoneStorage); bindPhoneOptions("f-toma_modelo", "f-toma_color", "Colores de fábrica", Rules.phoneColors);
    const state = () => ({ currency: $("#f-moneda").value, due: Math.max(0, Math.round((Number($("#f-precio").value) - ($("#f-toma").checked ? Number($("#f-toma_valor").value) : 0)) * 100) / 100) });
    const reset = bindPhonePay(state, () => phone.costo_moneda !== $("#f-moneda").value);
    ["f-precio", "f-toma_valor"].forEach((x) => $(`#${x}`).addEventListener("input", reset));
    $("#f-moneda").addEventListener("change", () => { $("#f-cobro_moneda").value = $("#f-moneda").value; $("label[for=f-toma_valor]").textContent = `Lo tomás en (${phoneColumn($("#f-moneda").value)}) *`; reset(); }); $("label[for=f-toma_valor]").textContent = `Lo tomás en (${phoneColumn(phone.precio_moneda)}) *`;
    $("#f-toma").addEventListener("change", (event) => { $("#phone-taken").hidden = !event.target.checked; reset(); });
    bindPhoneClient("Cliente ya cargado: la venta queda en su ficha.");
    // Viene de un presupuesto: llega con el cliente, el precio y el equipo que entrega.
    if (quote) {
      const set = (name, value) => { const field = $(`#f-${name}`); field.value = value ?? ""; field.dispatchEvent(new Event("input")); field.dispatchEvent(new Event("change")); };
      set("moneda", quote.moneda); ["cliente", "telefono", "precio"].forEach((x) => set(x, quote[x])); $("#phone-clients").hidden = true;
      if (Number(quote.toma_valor)) { $("#f-toma").checked = true; $("#f-toma").dispatchEvent(new Event("change")); ["modelo", "capacidad", "color", "bateria", "valor"].forEach((x) => set(`toma_${x}`, quote[`toma_${x}`])); }
      const notes = [new Date(quote.vence) < new Date() ? "El presupuesto venció: revisá el precio y la cotización." : "", Number(quote.sena) ? "Si ya te dejó la seña, contala en lo que cobrás. Si la pagó con otro medio, cargá el resto después con Registrar cobro." : ""].filter(Boolean);
      if (notes.length) $("#phone-hint").insertAdjacentHTML("beforebegin", `<p class="delivery-warning span-2">${notes.join("<br>")}</p>`);
      data.modalDirty = false;
    }
  }
  // Al escribir el nombre o el teléfono ofrece los clientes ya cargados.
  function bindPhoneClient(done) {
    const suggest = () => {
      $("#f-cliente_id").value = ""; const name = fold($("#f-cliente").value), tel = $("#f-telefono").value.replace(/\D/g, ""), box = $("#phone-clients");
      const found = name.length < 2 && tel.length < 4 ? [] : data.clients.filter((x) => name.length >= 2 && fold(x.nombre).includes(name) || tel.length >= 4 && String(x.telefono || "").replace(/\D/g, "").includes(tel)).slice(0, 4);
      box.hidden = !found.length; box.innerHTML = found.map((x) => `<button type="button" class="button" data-phone-client="${esc(x.id)}">${esc(x.nombre)}${x.telefono ? ` · ${esc(x.telefono)}` : ""}</button>`).join("");
    };
    ["f-cliente", "f-telefono"].forEach((x) => $(`#${x}`).addEventListener("input", suggest));
    $("#phone-clients").addEventListener("click", (event) => { const button = event.target.closest("[data-phone-client]"), client = button && data.clients.find((x) => String(x.id) === button.dataset.phoneClient); if (!client) return; $("#f-cliente").value = client.nombre; $("#f-telefono").value = client.telefono || ""; $("#f-cliente_id").value = client.id; $("#phone-clients").innerHTML = `<p class="muted">${done}</p>`; data.modalDirty = true; });
  }
  function openPhonePayment(id) {
    const phone = findPhone(id); if (!phone?.vendido) return; const sale = Rules.phoneSale(phone), due = Rules.balance(sale);
    openModal("Registrar cobro", Rules.phoneName(phone).toUpperCase(), `<div class="form-grid">${phonePayFields(sale.moneda, getBlueRate())}</div>`, actionButtons("Cancelar", "Registrar cobro"));
    const form = $("#modal-form"); form.dataset.action = "pay-phone"; form.dataset.id = id; decimalFields(); bindPhonePay(() => ({ currency: sale.moneda, due }));
  }
  function phoneCall(action, form, values) {
    const key = () => crypto.randomUUID(), id = Number(form.dataset.id) || null, pay = (currency, due) => Number(values.cobrado) > 0 ? { ...Rules.phonePayment({ cobrado: values.cobrado, moneda: values.cobro_moneda, cotizacion: values.cotizacion, medio: values.medio }, currency, due), clave: key() } : null;
    if (action === "save-phone") return ["e30_equipo_guardar", { p_id: id, p_equipo: Rules.validatePhone({ ...values, modelo: phoneModel(values.modelo) }), p_medio: !id && values.en_caja ? values.medio : null, p_clave: id ? null : key() }];
    const phone = findPhone(id); if (!phone) throw new Error("No se encontró el equipo.");
    if (action === "pay-phone") { const sale = Rules.phoneSale(phone), part = pay(sale.moneda, Rules.balance(sale)); if (!part) throw new Error("Ingresá cuánto cobraste."); return ["e30_equipo_cobrar", { p_id: id, p_pago: part }]; }
    const client = Rules.validateClient({ nombre: values.cliente, telefono: values.telefono }), price = Math.round(Number(values.precio) * 100) / 100; if (!(price > 0)) throw new Error("Ingresá el precio final.");
    // Mismo nombre y mismo teléfono: es un cliente que ya existe.
    const known = values.cliente_id || (phoneKey(client.telefono).length >= 8 && data.clients.find((x) => phoneKey(x.telefono) === phoneKey(client.telefono) && fold(x.nombre) === fold(client.nombre))?.id) || "";
    let taken = null, value = 0;
    if (values.toma) { const row = Rules.validatePhone({ modelo: phoneModel(values.toma_modelo), capacidad: values.toma_capacidad, color: values.toma_color, bateria: values.toma_bateria, imei: values.toma_imei, costo: values.toma_valor, precio: 0 }); value = row.costo; if (!(value > 0)) throw new Error("Ingresá en cuánto tomás el equipo."); if (value > price) throw new Error("El equipo que tomás no puede valer más que la venta."); taken = { modelo: row.modelo, capacidad: row.capacidad, color: row.color, bateria: row.bateria, imei: row.imei, valor: value }; }
    if (phone.costo_moneda !== values.moneda && !(Number(values.cotizacion) > 0)) throw new Error("Ingresá la cotización que usaste.");
    const due = Math.round((price - value) * 100) / 100, part = pay(values.moneda, due), left = Math.round((due - (part?.importe || 0)) * 100) / 100;
    if (left > 0 && !data.attempt?.uncertain && !window.confirm(`${client.nombre} queda debiendo ${orderMoney(left, values.moneda)}. ¿Registrar la venta igual?`)) return null;
    return ["e30_equipo_vender", { p_id: id, p_venta: { clave: form._quote?.clave || key(), cliente_id: known, cliente: client.nombre, telefono: client.telefono, precio: price, moneda: values.moneda, cotizacion: Number(values.cotizacion) > 0 ? Number(values.cotizacion) : null, garantia_dias: values.garantia_dias === "Sin garantía" ? 0 : Number(values.garantia_dias), garantia_condiciones: values.garantia_dias === "Sin garantía" ? "" : values.garantia_condiciones.trim() }, p_pago: part, p_tomado: taken }];
  }
  // Después de un corte se reenvía exactamente lo mismo, con la misma clave: la base no lo repite.
  async function savePhone(action, form, values) {
    const attempt = data.attempt ||= {}, entered = JSON.stringify(values), repeat = attempt.uncertain && attempt.call;
    if (!repeat) { attempt.call = phoneCall(action, form, values); attempt.entered = entered; if (!attempt.call) return null; }
    const { data: id, error } = await sb.rpc(attempt.call[0], attempt.call[1]); if (error) throw error;
    notice(repeat && attempt.entered !== entered ? "Se guardó lo que habías cargado antes del corte. Revisalo." : { "save-phone": "iPhone guardado.", "sell-phone": "Venta registrada.", "pay-phone": "Cobro registrado." }[action]);
    return action === "pay-phone" ? form.dataset.id : id;
  }
  const phoneWarranty = (sale) => { const end = Rules.warrantyEnd(sale); return end ? shortDay(end) : ""; };
  function openPhone(id) {
    const x = findPhone(id); if (!x) return; const sale = x.vendido ? Rules.phoneSale(x) : null, due = sale ? Rules.balance(sale) : 0, item = (label, value) => value ? `<div class="detail-item"><small>${label}</small><b>${value}</b></div>` : "";
    const taken = data.phones.find((y) => String(y.recibido_en) === String(x.id)), profit = sale ? sale.total - sale.costo_total : 0, until = sale ? phoneWarranty(sale) : "";
    openModal(Rules.phoneName(x), sale ? "VENDIDO" : "DISPONIBLE", `<div class="detail-grid">${item("Estado", esc(x.condicion))}${item("Batería", x.bateria ? `${x.bateria}%` : "")}${item("IMEI", esc(x.imei || ""))}${item(x.origen === "Parte de pago" ? "Lo tomaste en" : "Te costó", orderMoney(x.costo, x.costo_moneda))}${sale ? `${item("Cliente", `${esc(x.cliente)}${x.telefono ? `<br>${esc(x.telefono)}` : ""}`)}${item("Vendido", `${orderMoney(x.venta_precio, x.venta_moneda)}<br>${shortDay(x.vendido)}`)}${item("Garantía", until ? `Hasta el ${until}` : "Sin garantía")}${item("Falta pagar", due > 0 ? orderMoney(due, sale) : "Nada")}${item("Ganancia", orderMoney(profit, sale))}` : item("Precio", Number(x.precio) > 0 ? orderMoney(x.precio, x.precio_moneda) : "Sin precio")}</div>
      ${x.detalles ? `<p>${esc(x.detalles)}</p>` : ""}${x.notas ? `<p class="muted">Nota interna: ${esc(x.notas)}</p>` : ""}
      <div class="quick-actions">${sale ? `${due > 0 ? `<button class="button primary" type="button" data-phone-pay="${x.id}">＋ Registrar cobro</button>` : ""}<button class="button" type="button" data-phone-ticket="${x.id}">Imprimir comprobante</button><button class="button" type="button" data-phone-message="${x.id}">Enviar por WhatsApp</button>${x.cliente_id ? `<button class="button" type="button" data-client="${esc(x.cliente_id)}">Ver cliente</button>` : ""}<button class="button danger" type="button" data-phone-undo="${x.id}">Anular venta</button>` : `<button class="button primary" type="button" data-phone-sell="${x.id}">Vender</button>${data.quotesOn ? `<button class="button" type="button" data-quote-phone="${x.id}">Presupuesto</button>` : ""}<button class="button" type="button" data-phone-edit="${x.id}">Editar</button>${x.origen === "Compra" ? `<button class="button danger" type="button" data-phone-remove="${x.id}">Quitar</button>` : ""}`}</div>
      ${sale ? `<h3 class="section-title">Pagos</h3>${Number(x.tomado_valor) ? `<div class="payment-row"><span>Equipo tomado${taken ? ` · ${esc(Rules.phoneName(taken))}` : ""}</span><b>${orderMoney(x.tomado_valor, x.venta_moneda)}</b></div>` : ""}${(x.equipo_pagos || []).map((p) => `<div class="payment-row"><span>${shortDay(p.creado)} · ${esc(p.medio)}${p.cobrado_moneda !== x.venta_moneda ? ` · descontó ${orderMoney(p.importe, x.venta_moneda)} a ${money(p.cotizacion)}` : ""}</span><b>${orderMoney(p.cobrado, p.cobrado_moneda)}</b></div>`).join("") || (Number(x.tomado_valor) ? "" : '<p class="muted">Todavía no pagó nada.</p>')}` : ""}
      <h3 class="section-title">Fotos</h3><div id="phone-photos"><p class="muted">Cargando fotos…</p></div>`, '<button class="button" type="button" data-close>Cerrar</button>');
    $("#modal-form").dataset.action = "dismiss"; showPhonePhotos(x.id);
  }
  async function showPhonePhotos(id) {
    const box = $("#phone-photos"); if (!box) return; let photos = null;
    try {
      const { data: userData, error: userError } = await sb.auth.getUser(); if (userError || !userData.user) throw new Error("La sesión expiró.");
      const store = sb.storage.from("ordenes-fotos"), { data: files, error } = await store.list(userData.user.id, { search: `equipo-${id}-`, limit: 100 }); if (error) throw error;
      const paths = (files || []).filter((x) => new RegExp(`^equipo-${id}-\\d+\\.jpg$`).test(x.name)).map((x) => `${userData.user.id}/${x.name}`).sort();
      if (!paths.length) photos = []; else { const { data: signed, error: signError } = await store.createSignedUrls(paths, 600); if (signError) throw signError; photos = paths.map((path, i) => ({ path, url: signed?.[i]?.signedUrl || "" })); }
    } catch (_) { /* se avisa abajo */ }
    if (!box.isConnected) return;
    box.innerHTML = `${photos ? photos.length ? `<div class="photo-row">${photos.map((x, i) => `<figure>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.url)}" alt="Foto ${i + 1}"></a>` : '<p class="muted">No se pudo abrir.</p>'}<button class="button" type="button" data-phone-photo-remove="${esc(x.path)}" data-phone-id="${id}">Quitar</button></figure>`).join("")}</div>` : '<p class="muted">Sin fotos.</p>' : '<p class="muted">No pudimos cargar las fotos.</p>'}<button class="button" type="button" data-phone-photo="${id}">＋ Agregar foto</button>`;
  }
  function addPhonePhoto(id) {
    const input = document.createElement("input"); input.type = "file"; input.accept = "image/*";
    input.addEventListener("change", async () => {
      const file = input.files?.[0]; if (!file) return;
      try { notice("Guardando la foto…"); const { blob, userId } = await compressPhoto(file); const { error } = await sb.storage.from("ordenes-fotos").upload(`${userId}/equipo-${id}-${Date.now()}.jpg`, blob, { contentType: "image/jpeg" }); if (error) throw error; notice("Foto guardada."); }
      catch (error) { notice(`No se pudo guardar la foto: ${error.message || error}`, true); }
      await showPhonePhotos(id);
    }, { once: true }); input.click();
  }
  async function removePhonePhoto(path, id) {
    if (!window.confirm("¿Quitar esta foto? No se puede recuperar.")) return;
    const { error } = await sb.storage.from("ordenes-fotos").remove([path]); notice(error ? `No se pudo quitar la foto: ${error.message}` : "Foto quitada.", Boolean(error)); await showPhonePhotos(id);
  }
  async function phoneChange(id, rpc, question, done) {
    if (data.busy || !window.confirm(question)) return; data.busy = true;
    try { const { error } = await sb.rpc(rpc, { p_id: Number(id) }); if (error) throw error; closeModal(); await refresh(); notice(done); }
    catch (error) { notice(Rules.isUncertain(error) ? "Se cortó la conexión. Cerrá, actualizá y revisá si se hizo." : error.message, true); } finally { data.busy = false; }
  }
  function phoneMessage(x) {
    const sale = Rules.phoneSale(x), due = Rules.balance(sale), until = phoneWarranty(sale), name = String(x.cliente).trim().split(/\s+/)[0];
    return [`Hola ${name}, gracias por tu compra en ${data.settings.i30Name || "i30"}.`, `📱 *${Rules.phoneName(x)}*${x.imei ? `\nIMEI: ${x.imei}` : ""}\nPrecio: ${orderMoney(x.venta_precio, x.venta_moneda)}${due > 0 ? `\nFalta pagar: ${orderMoney(due, sale)}` : ""}`, until ? `🛡️ Garantía hasta el *${until}*.${x.garantia_condiciones ? `\n${x.garantia_condiciones}` : ""}` : "", "Ante cualquier duda, escribinos por acá."].filter(Boolean).join("\n\n");
  }
  function openPhoneMessage(id) {
    const x = findPhone(id); if (!x?.vendido) return; const phone = whatsappPhone(x);
    openModal("Mensaje de la venta", Rules.phoneName(x).toUpperCase(), `${phone ? "" : '<p class="muted">Esta venta no tiene teléfono: en WhatsApp vas a elegir a quién mandárselo.</p>'}<div class="field"><label for="phone-text">Podés cambiarlo antes de mandarlo</label><textarea id="phone-text" class="delivery-text">${esc(phoneMessage(x))}</textarea></div>`, '<button class="button" type="button" data-close>Ahora no</button><button class="button primary" type="button" id="phone-send">Enviar por WhatsApp</button>');
    $("#phone-send").addEventListener("click", () => { window.open(`https://wa.me/${phone}?text=${encodeURIComponent($("#phone-text").value)}`, "_blank", "noopener"); closeModal(); });
  }
  // ---- Presupuestos de iPhones ----
  // No tocan Caja ni Reportes: recién cuentan al convertirlos en venta.
  const findQuote = (id) => data.quotes.find((x) => String(x.id) === String(id));
  const quoteProfit = (x) => x.costo == null ? null : Math.round((Number(x.precio) - Number(x.costo)) * 100) / 100;
  const quoteInfo = (x) => `${esc(x.cliente || "Sin nombre")} · ${Number(x.toma_valor) ? `entrega ${esc(Rules.phoneName(Rules.quoteTaken(x)))}` : "sin equipo a cuenta"}`;
  function quoteRow(x) {
    const state = Rules.quoteState(x, data.phones);
    return `<article class="order-row"><button type="button" class="row-main phone-open" data-quote="${x.id}"><b>${esc(Rules.phoneName(x))}</b><small>${quoteInfo(x)} · ${shortDay(x.creado)}</small></button><span class="state-pill ${{ Vigente: "ready", Vencido: "pending", Vendido: "closed" }[state]}">${state}</span><b class="money">${orderMoney(Rules.quoteDue(x), x)}</b></article>`;
  }
  // Sirve para uno nuevo, para editar y para cotizar un equipo de la lista.
  function openQuoteForm(quote = null, phone = null) {
    const margin = Number(data.settings.phoneMargin ?? 80) || 0, same = phone && phone.costo_moneda === phone.precio_moneda;
    const x = quote || (phone ? { ...phone, cliente: "", telefono: "", notas: "", moneda: phone.precio_moneda, costo: same ? phone.costo : null, precio: Number(phone.precio) || "", equipo_id: phone.id } : { moneda: "USD" }), profit = x.costo != null && x.costo !== "" && Number(x.precio) ? quoteProfit(x) : x.moneda === "USD" ? margin : "", taken = Number(x.toma_valor) > 0;
    openModal(quote ? `Editar presupuesto #${quote.id}` : "Nuevo presupuesto", "IPHONES", `<input type="hidden" id="f-cliente_id"><h3 class="section-title">Cliente</h3><div class="form-grid">${formField("Nombre", "cliente", x.cliente || "")}${formField("Teléfono", "telefono", x.telefono || "", "tel")}</div><div id="phone-clients" class="quick-actions" aria-live="polite" hidden></div>
      <h3 class="section-title">El iPhone que quiere</h3><div class="form-grid">${formField("Modelo *", "modelo", x.modelo || "")}${formField("Capacidad", "capacidad", x.capacidad || "")}${formField("Color", "color", x.color || "")}${selectField("Estado", "condicion", ["Usado", "Nuevo"], x.condicion || "Usado")}${formField("Batería (%)", "bateria", x.bateria ?? "", "number")}${formField("Detalles que ve el cliente", "detalles", x.detalles || "")}</div>
      <h3 class="section-title">Precio</h3><div class="form-grid">${formField("Te cuesta (solo lo ves vos)", "costo", x.costo ?? "", "number")}${formField("Le ganás (solo lo ves vos)", "ganancia", profit, "number")}${formField("Precio para el cliente *", "precio", x.precio ?? "", "number")}${currencyField("Moneda", "moneda", x.moneda || "USD")}</div>
      <label class="check-row"><input type="checkbox" name="toma" id="f-toma" ${taken ? "checked" : ""}><span><b>Deja un equipo en parte de pago</b><small>Anotá lo que te cuenta. El valor se confirma al revisarlo.</small></span></label>
      <div id="phone-taken" class="form-grid" ${taken ? "" : "hidden"}>${formField("Modelo *", "toma_modelo", x.toma_modelo || "")}${formField("Lo tomás en *", "toma_valor", taken ? x.toma_valor : "", "number")}${formField("Capacidad", "toma_capacidad", x.toma_capacidad || "")}${formField("Color", "toma_color", x.toma_color || "")}${formField("Batería (%)", "toma_bateria", x.toma_bateria ?? "", "number")}${formField("Detalles", "toma_detalles", x.toma_detalles || "")}</div>
      <div class="account-total"><span>Diferencia a pagar</span><strong id="quote-due">—</strong></div><p class="muted" id="quote-hint" aria-live="polite"></p>
      <h3 class="section-title">Condiciones</h3><div class="form-grid"><div class="field"><label for="f-horas">Válido por</label><select id="f-horas" name="horas"><option value="24">24 horas</option><option value="48">48 horas</option><option value="72">3 días</option><option value="168">7 días</option></select></div>${warrantyField(x.garantia_dias ?? 30)}${formField("Seña para reservarlo (opcional)", "sena", x.sena ?? "", "number", "span-2")}<div class="field span-2"><label for="f-notas">Notas internas</label><textarea id="f-notas" name="notas" placeholder="Ej. a qué mayorista se lo pedís">${esc(x.notas || "")}</textarea></div></div>${modelList()}`, actionButtons());
    const form = $("#modal-form"); form.dataset.action = "save-quote"; form.dataset.id = quote?.id || ""; form._phoneId = x.equipo_id || null; decimalFields();
    ["", "toma_"].forEach((x) => { $(`#f-${x}modelo`).setAttribute("list", "phone-models"); bindPhoneOptions(`f-${x}modelo`, `f-${x}capacidad`, "Capacidades de fábrica", Rules.phoneStorage); bindPhoneOptions(`f-${x}modelo`, `f-${x}color`, "Colores de fábrica", Rules.phoneColors); $(`#f-${x}bateria`).inputMode = "numeric"; });
    const cost = $("#f-costo"), gain = $("#f-ganancia"), price = $("#f-precio"), currency = $("#f-moneda"), round = (value) => Math.round(value * 100) / 100;
    const show = () => {
      const due = round(Number(price.value) - ($("#f-toma").checked ? Number($("#f-toma_valor").value) : 0)), rate = getBlueRate(), other = currency.value === "USD" ? "ARS" : "USD";
      $("#quote-due").textContent = Number(price.value) > 0 ? orderMoney(due, currency.value) : "—";
      $("#quote-hint").textContent = due < 0 ? "El equipo que tomás vale más que el que vendés." : Number(price.value) > 0 && rate ? `Son ${orderMoney(other === "ARS" ? Math.round(due * rate) : round(due / rate), other)} con el dólar a ${money(rate)}.` : "";
    };
    const fromCost = () => { if (Number(cost.value) > 0) price.value = round(Number(cost.value) + Number(gain.value)); show(); };
    cost.addEventListener("input", fromCost); gain.addEventListener("input", fromCost); gain.min = "";
    price.addEventListener("input", () => { if (Number(cost.value) > 0 && price.value !== "") gain.value = round(Number(price.value) - Number(cost.value)); show(); });
    currency.addEventListener("change", () => { if (!Number(cost.value)) gain.value = currency.value === "USD" ? margin : Math.round(margin * getBlueRate()) || ""; show(); });
    $("#f-toma_valor").addEventListener("input", show); $("#f-toma").addEventListener("change", (event) => { $("#phone-taken").hidden = !event.target.checked; show(); });
    bindPhoneClient("Cliente ya cargado."); show();
  }
  async function saveQuote(form, values) {
    const attempt = data.attempt ||= {}, id = Number(form.dataset.id) || null, model = (value) => String(value || "").trim() ? phoneModel(value) : "";
    const row = Rules.validateQuote({ ...values, modelo: model(values.modelo), toma_modelo: model(values.toma_modelo) }, getBlueRate());
    // La misma clave en cada reintento: después de un corte no se repite.
    const request = id ? sb.from("presupuestos").update(row).eq("id", id) : sb.from("presupuestos").upsert({ ...row, equipo_id: form._phoneId, clave: attempt.key ||= crypto.randomUUID() }, { onConflict: "clave" });
    const { data: saved, error } = await request.select("id").single(); if (error) throw error;
    notice("Presupuesto guardado."); return saved.id;
  }
  function openQuote(id) {
    const x = findQuote(id); if (!x) return; const state = Rules.quoteState(x, data.phones), sold = state === "Vendido" && data.phones.find((y) => y.clave_venta === x.clave), due = Rules.quoteDue(x), pesos = Rules.quotePesos(x, due), profit = quoteProfit(x), item = (label, value) => value ? `<div class="detail-item"><small>${label}</small><b>${value}</b></div>` : "";
    openModal(Rules.phoneName(x), `PRESUPUESTO #${x.id} · ${state.toUpperCase()}`, `<div class="detail-grid">${item("Cliente", `${esc(x.cliente || "Sin nombre")}${x.telefono ? `<br>${esc(x.telefono)}` : ""}`)}${item("Precio", orderMoney(x.precio, x))}${Number(x.toma_valor) ? item("Entrega", `${esc(Rules.phoneName(Rules.quoteTaken(x)))}<br>${orderMoney(x.toma_valor, x)}`) : ""}${item(Number(x.toma_valor) ? "Diferencia a pagar" : "Total", `${orderMoney(due, x)}${pesos ? `<br>${money(pesos)}` : ""}`)}${Number(x.sena) ? item("Seña para reservarlo", orderMoney(x.sena, x)) : ""}${item("Válido hasta", date(x.vence))}${x.costo != null ? item("Te cuesta", orderMoney(x.costo, x)) + item("Le ganás", orderMoney(profit, x)) : ""}</div>
      ${[x.toma_bateria ? `batería ${x.toma_bateria}%` : "", x.toma_detalles].some(Boolean) ? `<p>Su equipo: ${esc([x.toma_bateria ? `batería ${x.toma_bateria}%` : "", x.toma_detalles].filter(Boolean).join(" · "))}</p>` : ""}${x.notas ? `<p class="muted">Nota interna: ${esc(x.notas)}</p>` : ""}${state === "Vencido" ? '<p class="delivery-warning">Está vencido. Editalo para actualizar el precio, el dólar y la fecha.</p>' : ""}
      <div class="quick-actions">${sold ? `<button class="button primary" type="button" data-phone="${sold.id}">Ver la venta</button>` : `<button class="button primary" type="button" data-quote-message="${x.id}">Enviar por WhatsApp</button><button class="button" type="button" data-quote-ticket="${x.id}">Imprimir</button><button class="button" type="button" data-quote-sell="${x.id}">Convertir en venta</button><button class="button" type="button" data-quote-edit="${x.id}">Editar</button>`}<button class="button danger" type="button" data-quote-remove="${x.id}">Borrar</button></div>`, '<button class="button" type="button" data-close>Cerrar</button>');
    $("#modal-form").dataset.action = "dismiss";
  }
  // Si el equipo todavía no está en la lista, primero se carga; si ya está, pasa directo a la venta.
  function sellQuote(id) {
    const x = findQuote(id); if (!x) return; const phone = findPhone(x.equipo_id);
    if (phone && !phone.vendido) openPhoneSale(phone.id, x); else openPhoneForm(null, x);
  }
  async function linkQuote(quote, phoneId) {
    const { error } = await sb.from("presupuestos").update({ equipo_id: Number(phoneId) }).eq("id", quote.id);
    if (!error) { const row = findQuote(quote.id); if (row) row.equipo_id = Number(phoneId); }
  }
  async function removeQuote(id) {
    if (data.busy || !window.confirm("¿Borrar este presupuesto? Si ya es una venta, la venta no se toca.")) return; data.busy = true;
    try { const { error } = await sb.from("presupuestos").update({ borrado: new Date().toISOString() }).eq("id", Number(id)); if (error) throw error; closeModal(); await refresh(); notice("Presupuesto borrado."); }
    catch (error) { notice(Rules.isUncertain(error) ? "Se cortó la conexión. Cerrá, actualizá y revisá si se borró." : error.message, true); } finally { data.busy = false; }
  }
  function openQuoteMessage(id) {
    const x = findQuote(id); if (!x) return; const phone = whatsappPhone(x), text = Rules.quoteText(x, { shop: data.settings.i30Name || "i30", format: orderMoney, date });
    openModal("Enviar presupuesto", Rules.phoneName(x).toUpperCase(), `${phone ? "" : '<p class="muted">No tiene teléfono: en WhatsApp vas a elegir a quién mandárselo.</p>'}<div class="field"><label for="phone-text">Podés cambiarlo antes de mandarlo</label><textarea id="phone-text" class="delivery-text">${esc(text)}</textarea></div>`, '<button class="button" type="button" data-close>Ahora no</button><button class="button primary" type="button" id="phone-send">Enviar por WhatsApp</button>');
    $("#phone-send").addEventListener("click", () => { window.open(`https://wa.me/${phone}?text=${encodeURIComponent($("#phone-text").value)}`, "_blank", "noopener"); closeModal(); });
  }
  // Papel para el cliente: sin costo, ganancia ni notas internas.
  async function printQuote(id) {
    const x = findQuote(id); if (!x) return notice("No se encontró el presupuesto.", true);
    const s = getE30Settings(), due = Rules.quoteDue(x), pesos = Rules.quotePesos(x, due), taken = Number(x.toma_valor) > 0, line = (label, value, extra = "") => `<div class="ticket-money-row ${extra}"><span>${label}</span><strong>${value}</strong></div>`, section = (label, value) => `<section class="ticket-section"><span class="ticket-label">${label}</span><p class="ticket-value">${value}</p></section><hr class="ticket-rule">`, specs = (battery, detail) => [battery ? `Batería ${battery}%` : "", esc(detail || "")];
    $("#print-area").innerHTML = `<div class="ticket"><div class="ticket-brand">${esc(s.i30Name || "i30 | iPhone Service")}</div>${ticketHeader(s.i30Address, s.i30Phone, s.i30Social, s.i30Hours)}
      <div class="ticket-kind">PRESUPUESTO</div><div class="ticket-order">#${x.id}</div><p class="ticket-date">${date(new Date())}</p><hr class="ticket-rule">
      ${x.cliente ? section("CLIENTE", esc(x.cliente)) : ""}${section("EQUIPO", [esc(Rules.phoneName(x)), esc(x.condicion), ...specs(x.bateria, x.detalles), Number(x.garantia_dias) ? `Garantía ${Number(x.garantia_dias)} días` : ""].filter(Boolean).join("<br>"))}${taken ? section("TU EQUIPO", [esc(Rules.phoneName(Rules.quoteTaken(x))), ...specs(x.toma_bateria, x.toma_detalles)].filter(Boolean).join("<br>")) : ""}
      <div class="ticket-money">${line("Precio", orderMoney(x.precio, x))}${taken ? line("Tu equipo", `− ${orderMoney(x.toma_valor, x)}`) : ""}${line(taken ? "DIFERENCIA" : "TOTAL", orderMoney(due, x), "ticket-balance")}${pesos ? line(`En pesos, hoy<br>dólar a ${money(x.cotizacion)}`, money(pesos)) : ""}${Number(x.sena) ? line("Seña para reservar", orderMoney(x.sena, x)) : ""}</div>
      ${section("CONDICIONES", `Válido hasta el ${date(x.vence)}.<br>${Rules.QUOTE_TERMS}${taken ? `<br>${Rules.QUOTE_TAKEN_TERMS}` : ""}${pesos ? "<br>El precio en pesos se ajusta al dólar del día en que pagues." : ""}`)}<p class="ticket-thanks">Gracias por consultarnos.<br>Documento no válido como factura.</p></div>`;
    await printTicketWithQZ();
  }
  async function copyPhoneList() {
    const rows = data.phones.filter((x) => !x.vendido && Number(x.precio) > 0), text = Rules.phoneListText(rows, orderMoney);
    try { await navigator.clipboard.writeText(text); notice(`Lista copiada: ${rows.length === 1 ? "1 iPhone" : `${rows.length} iPhones`}. Pegala en WhatsApp.`); }
    catch { openModal("Lista de iPhones", "COPIAR", `<div class="field"><label for="phone-list-text">Mantené apretado para copiar</label><textarea id="phone-list-text" class="delivery-text" readonly>${esc(text)}</textarea></div>`, '<button class="button" type="button" data-close>Cerrar</button>'); $("#phone-list-text").select(); }
  }
  // Comprobante para el cliente: sin costo, ganancia ni notas internas.
  async function printPhoneTicket(id) {
    const x = findPhone(id); if (!x?.vendido) return notice("No se encontró la venta para imprimir.", true);
    const s = getE30Settings(), sale = Rules.phoneSale(x), due = Rules.balance(sale), until = phoneWarranty(sale), line = (label, value, extra = "") => `<div class="ticket-money-row ${extra}"><span>${label}</span><strong>${value}</strong></div>`, section = (label, value) => `<section class="ticket-section"><span class="ticket-label">${label}</span><p class="ticket-value">${value}</p></section><hr class="ticket-rule">`;
    const taken = data.phones.find((y) => String(y.recibido_en) === String(x.id));
    $("#print-area").innerHTML = `<div class="ticket"><div class="ticket-brand">${esc(s.i30Name || "i30 | iPhone Service")}</div>${ticketHeader(s.i30Address, s.i30Phone, s.i30Social, s.i30Hours)}
      <div class="ticket-kind">COMPROBANTE DE VENTA</div><div class="ticket-order">EQUIPO #${x.id}</div><p class="ticket-date">${date(x.vendido)}</p><hr class="ticket-rule">
      ${section("CLIENTE", `${esc(x.cliente)}${x.telefono ? `<br>${esc(formatPhone(x.telefono))}` : ""}`)}${section("EQUIPO", [esc(Rules.phoneName(x)), esc(x.condicion) + (x.bateria ? ` · Batería ${x.bateria}%` : ""), x.imei ? `IMEI ${esc(x.imei)}` : "", esc(x.detalles || "")].filter(Boolean).join("<br>")).replace(/<hr[^>]*>$/, "")}
      <div class="ticket-money">${line("Precio", orderMoney(x.venta_precio, x.venta_moneda))}${Number(x.tomado_valor) ? line(`Entregó ${esc(taken ? Rules.phoneName(taken) : "equipo")}`, orderMoney(x.tomado_valor, x.venta_moneda)) : ""}${(x.equipo_pagos || []).map((p) => line(`Pagó · ${esc(p.medio)}${p.cobrado_moneda !== x.venta_moneda ? `<br>a ${money(p.cotizacion)}` : ""}`, orderMoney(p.cobrado, p.cobrado_moneda))).join("")}${line(due > 0 ? "FALTA PAGAR" : "SALDO", orderMoney(due, sale), "ticket-balance")}</div>
      ${section("GARANTÍA", until ? `${Number(x.garantia_dias)} días, hasta el ${until}.${x.garantia_condiciones ? `<br>${esc(x.garantia_condiciones)}` : ""}` : "Equipo vendido sin garantía.")}<p class="ticket-thanks">Gracias por tu compra.<br>Documento no válido como factura.</p></div>`;
    await printTicketWithQZ();
  }
  // ---- Buscador general ----
  function openSearch() {
    openModal("Buscar", "TODO G30", '<div class="search-wrap"><span>⌕</span><input id="global-search" type="search" placeholder="Cliente, teléfono, modelo, IMEI o número…" aria-label="Buscar en todo" autocomplete="off" enterkeyhint="search"></div><div id="global-results" aria-live="polite"></div>', '<button class="button" type="button" data-close>Cerrar</button>');
    $("#modal-form").dataset.action = "dismiss";
    const input = $("#global-search"), box = $("#global-results");
    const show = () => {
      if (!input.value.trim()) { box.innerHTML = '<p class="muted">También busca en la papelera.</p>'; return; }
      const found = Rules.searchAll([...data.orders, ...data.trash], data.clients, input.value), top = found.orders.slice(0, 40), people = found.clients.slice(0, 10), phones = Rules.searchPhones(data.phones, input.value).slice(0, 20), quotes = Rules.searchPhones(data.quotes, input.value).slice(0, 10);
      box.innerHTML = `${people.length ? `<h3 class="section-title">Clientes</h3>${people.map((x) => `<button type="button" class="drill-row" data-client="${esc(x.id)}"><span><b>${esc(x.nombre)}</b><small>${esc(x.telefono || "Sin teléfono")}</small></span></button>`).join("")}` : ""}${phones.length ? `<h3 class="section-title">iPhones</h3>${phones.map(phoneRow).join("")}` : ""}${quotes.length ? `<h3 class="section-title">Presupuestos de iPhones</h3>${quotes.map((x) => `<button type="button" class="drill-row" data-quote="${x.id}"><span><b>${esc(Rules.phoneName(x))}</b><small>${quoteInfo(x)} · ${Rules.quoteState(x, data.phones)}</small></span><b class="money">${orderMoney(Rules.quoteDue(x), x)}</b></button>`).join("")}` : ""}${top.length ? `<h3 class="section-title">Órdenes</h3>${top.map((x) => orderRow(x, `${esc(orderPerson(x))} · ${esc(x.borrada ? "En papelera" : x.estado)}${x.borrada ? "" : dueText(x)}<br>${esc(x.falla || "")}`, shortDay(x.creada))).join("")}` : ""}${found.orders.length > top.length ? `<p class="muted">Hay ${found.orders.length - top.length} más. Escribí algo más para achicar la lista.</p>` : ""}`
        || emptyState(["orders", "clients", "trash"], "No encontramos nada con esa búsqueda.");
    };
    ["input", "change"].forEach((name) => input.addEventListener(name, (event) => { event.stopPropagation(); show(); }));
    input.addEventListener("keydown", (event) => { if (event.key !== "Enter") return; event.preventDefault(); box.querySelector("[data-open-order],[data-client],[data-phone]")?.click(); });
    show(); input.focus();
  }
  function openPartForm(order) {
    const items = data.stockItems.filter((x) => x.activo && Number(x.cantidad) > 0).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const body = `<input type="hidden" name="modo" id="f-modo"><div class="segmented" role="group" aria-label="De dónde salió"><button type="button" data-part-mode="stock" ${items.length ? "" : "disabled"}>Lo tenía</button><button type="button" data-part-mode="compra">Lo compré para este</button></div>
      <div id="part-stock"><div class="field"><label for="f-item_id">Repuesto</label><select id="f-item_id" name="item_id">${items.map((x) => `<option value="${x.id}">${esc(x.nombre)} · ${Number(x.cantidad)} en stock</option>`).join("")}</select></div></div>
      <div id="part-buy"><div class="field"><label for="f-descripcion">¿Qué compraste?</label><input id="f-descripcion" name="descripcion" autocomplete="off" placeholder="Ej. Módulo iPhone 13"></div>${selectField("¿Cómo lo pagaste?", "medio", Rules.PAYMENT_METHODS, "Efectivo")}</div>
      <div class="quick-pair"><div class="field"><label for="f-costo" id="part-cost-label">Costo ($)</label><input id="f-costo" name="costo" type="number" min="0" step="any" inputmode="decimal" required></div>${formField("Cantidad", "cantidad", "1", "number")}</div><p class="muted" id="part-hint"></p>`;
    openModal("Agregar repuesto", `ORDEN #${order.id} · ${esc(order.modelo || "")}`, body, actionButtons());
    const form = $("#modal-form"); form.dataset.action = "add-part"; form.dataset.id = order.id;
    const fillCost = () => { const item = items.find((x) => String(x.id) === $("#f-item_id").value); $("#f-costo").value = item && Number(item.costo) > 0 ? Number(item.costo) : ""; };
    const setMode = (mode) => {
      $("#f-modo").value = mode; $$("[data-part-mode]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.partMode === mode)));
      const buying = mode === "compra"; $("#part-stock").hidden = buying; $("#part-buy").hidden = !buying; $("#f-descripcion").required = buying;
      $("#part-cost-label").textContent = buying ? "Pagaste, cada uno ($)" : "Costo, cada uno ($)";
      $("#part-hint").textContent = buying ? "Se suma al costo de la orden y se anota como salida en Caja. El stock no cambia." : "Se suma al costo de la orden y baja del stock. La caja no cambia.";
      if (buying) $("#f-costo").value = ""; else fillCost();
    };
    $("#f-item_id").addEventListener("change", fillCost);
    $$("[data-part-mode]").forEach((x) => x.addEventListener("click", () => setMode(x.dataset.partMode)));
    setMode(items.length ? "stock" : "compra");
  }
  async function removePart(partId) {
    if (!confirm("¿Quitar este repuesto? Si salió del stock, vuelve; si lo compraste, se borra esa salida de Caja.")) return;
    const { data: orderId, error } = await sb.rpc("e30_quitar_repuesto", { p_id: Number(partId) });
    if (error) return notice(error.message, true);
    // Si era el único costo, la orden vuelve a Costos pendientes: un costo de $ 0 mostraría ganancia de más.
    const { data: left } = await sb.from("ordenes").select("costo").eq("id", orderId).maybeSingle();
    if (left && !(Number(left.costo) > 0)) await sb.from("ordenes").update({ costos_cargados: false }).eq("id", orderId);
    closeModal(); await refresh(); notice("Repuesto quitado."); await openOrder(orderId);
  }
  function restockItems() { return data.stockItems.filter((x) => x.activo && Number(x.minimo) > 0 && Number(x.cantidad) <= Number(x.minimo)).sort((a, b) => Number(a.cantidad) - Number(b.cantidad)); }
  function renderRestock() {
    const box = $("#home-restock"); if (!box) return; const items = restockItems(); box.hidden = !items.length; if (!items.length) return;
    $("#home-restock-list").innerHTML = items.slice(0, 5).map((x) => { const qty = Number(x.cantidad); return `<div class="home-stock-row"><span>${esc(x.nombre)}</span><b class="${qty > 0 ? "" : "goal-missing"}">${qty > 0 ? `${qty === 1 ? "Queda 1" : `Quedan ${qty}`}` : "No hay"}</b></div>`; }).join("") + (items.length > 5 ? `<p class="muted">Y ${items.length - 5} más en Stock.</p>` : "");
  }
  function sendRestockList() {
    const items = restockItems(); if (!items.length) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(`Hola, ¿tenés esto y a cuánto?\n${items.map((x) => `- ${x.nombre}`).join("\n")}`)}`, "_blank", "noopener");
  }
  function openCostsForm(order) {
    const body = `<p class="muted">Completá estos datos cuando tengas un rato. No hace falta cargarlos al recibir el equipo. Los importes están expresados en ${esc(order.moneda || "ARS")}.</p><div class="form-grid">
      ${formField("Costo del repuesto ($)", "costo_repuesto", order.costo_repuesto ?? 0, "number")}
      ${formField("Mano de obra ($)", "costo_mano_obra", order.costo_mano_obra ?? 0, "number")}
      ${formField("Otros gastos ($)", "costo_otros", order.costo_otros ?? 0, "number")}
      <p class="muted span-2">No modifica caja ni stock. Solo calcula la rentabilidad de la reparación.</p>
    </div>`;
    openModal("Completar costos", `ORDEN #${order.id} · ${esc(order.modelo || "")}`, body, actionButtons("Después", "Guardar costos"));
    $("#modal-form").dataset.action = "save-order-costs"; $("#modal-form").dataset.id = order.id;
  }
  async function compressPhoto(file) {
    if (!file || !file.type.startsWith("image/")) throw new Error("Elegí una imagen válida.");
    const image = new Image(), objectUrl = URL.createObjectURL(file);
    try {
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error("No se pudo leer la foto."));image.src=objectUrl;});
      const scale=Math.min(1,1280/Math.max(image.width,image.height)), canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
      canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
      let blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.68));if(!blob)throw new Error("No se pudo comprimir la foto.");
      let quality=0.58;while(blob.size>240*1024&&quality>=0.38){blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));quality-=0.08;}
      if(blob.size>256*1024)throw new Error("La foto sigue siendo pesada. Probá con otra imagen.");
      const {data:userData,error:userError}=await sb.auth.getUser();if(userError||!userData.user)throw new Error("La sesión expiró. Volvé a ingresar.");
      return { blob, userId: userData.user.id };
    } finally { URL.revokeObjectURL(objectUrl); }
  }
  async function storeOrderPhoto(orderId, file, moment = "ingreso") {
      const { blob, userId } = await compressPhoto(file);
      // La primera de ingreso conserva el nombre de siempre; las demás se reconocen por el nombre, sin tocar la base.
      const order=[...data.orders,...data.trash].find(x=>String(x.id)===String(orderId));
      const first=moment==="ingreso"&&!order?.foto_path, path=userId+"/"+orderId+(first?"":"-"+moment+"-"+Date.now())+".jpg";
      const uploaded=await sb.storage.from("ordenes-fotos").upload(path,blob,{contentType:"image/jpeg",upsert:true});if(uploaded.error)throw uploaded.error;
      if(first){const saved=await sb.from("ordenes").update({foto_path:path}).eq("id",orderId);if(saved.error)throw saved.error;if(order)order.foto_path=path;}
  }
  async function addOrderPhoto(orderId, moment) {
    const input=document.createElement("input");input.type="file";input.accept="image/*";input.capture="environment";
    input.addEventListener("change",async()=>{const file=input.files?.[0];if(!file)return;try{notice("Guardando la foto…");await storeOrderPhoto(orderId,file,moment);notice("Foto guardada.");}catch(error){notice("No se pudo guardar la foto: "+(error.message||error),true);}if(String(data.currentOrder?.id)===String(orderId))await showOrderPhotos(data.currentOrder);},{once:true});input.click();
  }
  async function listOrderPhotos(order) {
    const { data: userData, error: userError } = await sb.auth.getUser(); if (userError || !userData.user) throw new Error("La sesión expiró.");
    const { data: files, error } = await sb.storage.from("ordenes-fotos").list(userData.user.id, { search: `${order.id}-`, limit: 100 }); if (error) throw error;
    const extra = (files || []).map((x) => ({ x, match: x.name.match(/^(\d+)-(ingreso|entrega)-(\d+)\.jpg$/) })).filter(({ match }) => match && match[1] === String(order.id)).sort((a, b) => Number(a.match[3]) - Number(b.match[3])).map(({ x, match }) => ({ path: `${userData.user.id}/${x.name}`, moment: match[2] }));
    const photos = [...(order.foto_path ? [{ path: order.foto_path, moment: "ingreso" }] : []), ...extra]; if (!photos.length) return [];
    const { data: signed, error: signError } = await sb.storage.from("ordenes-fotos").createSignedUrls(photos.map((x) => x.path), 600); if (signError) throw signError;
    return photos.map((x, i) => ({ ...x, url: signed?.[i]?.signedUrl || "" }));
  }
  async function showOrderPhotos(order) {
    const box = $("#order-photos"); if (!box) return; let photos = null;
    try { photos = await listOrderPhotos(order); } catch (_) { /* se avisa abajo */ }
    if (!box.isConnected) return;
    box.innerHTML = [["ingreso", "Ingreso"], ["entrega", "Entrega"]].map(([moment, label]) => {
      const rows = (photos || []).filter((x) => x.moment === moment);
      return `<div><p><b>${label}</b></p>${rows.length ? `<div class="photo-row">${rows.map((x, i) => `<figure>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.url)}" alt="Foto de ${moment} ${i + 1}"></a>` : '<p class="muted">No se pudo abrir.</p>'}<button class="button" type="button" data-remove-photo="${esc(x.path)}">Quitar</button></figure>`).join("")}</div>` : photos ? '<p class="muted">Sin fotos.</p>' : ""}<button class="button" type="button" data-add-photo="${order.id}" data-moment="${moment}">＋ Foto de ${moment}</button></div>`;
    }).join("") + (photos ? "" : '<p class="muted">No pudimos cargar las fotos guardadas. Cerrá la orden y volvé a abrirla.</p>');
  }
  async function removeOrderPhoto(path) {
    const order = data.currentOrder; if (!order || !window.confirm("¿Quitar esta foto? No se puede recuperar.")) return;
    try {
      const { error } = await sb.storage.from("ordenes-fotos").remove([path]); if (error) throw error;
      if (order.foto_path === path) { const saved = await sb.from("ordenes").update({ foto_path: null }).eq("id", order.id); if (saved.error) throw saved.error; [...data.orders, ...data.trash, order].filter((x) => x.id === order.id).forEach((x) => { x.foto_path = null; }); }
      notice("Foto quitada.");
    } catch (error) { notice(`No se pudo quitar la foto: ${error.message || error}`, true); }
    await showOrderPhotos(order);
  }
  // Cobrar en pesos una orden en dólares necesita la migración 20270101. Si todavía no se aplicó, la opción no aparece.
  async function pesoPaymentsReady() {
    if (pesoPaymentsReady.ok) return true;
    const { error } = await sb.from("pagos").select("cobrado_ars").limit(1); return pesoPaymentsReady.ok = !error;
  }
  async function openPayment(orderId, balance) {
    const order = data.orders.find(row => String(row.id) === String(orderId)) || data.currentOrder || { moneda: "ARS" }, usd = order.moneda === "USD", inArs = usd && await pesoPaymentsReady();
    const body = `${inArs ? '<input type="hidden" name="modo" id="f-modo"><div class="segmented" role="group" aria-label="Cómo te pagaron"><button type="button" data-pay-mode="usd">En dólares</button><button type="button" data-pay-mode="ars">En pesos</button></div>' : ""}<div class="form-grid">${formField(usd ? "Importe (US$) *" : "Importe del pago *", "importe", balance, "number")}${inArs ? `${formField("Pesos recibidos ($) *", "pesos", "", "number")}${formField("Cotización usada ($) *", "cotizacion", getBlueRate() || "", "number")}` : ""}${selectField("Medio de pago", "medio", Rules.PAYMENT_METHODS, "Efectivo")}<p class="muted span-2" id="pay-hint"></p></div>`;
    openModal("Registrar pago", `ORDEN #${orderId}`, body, actionButtons("Cancelar", "Registrar pago"));
    $("#modal-form").dataset.action = "save-payment"; $("#modal-form").dataset.id = orderId;
    $$("#modal-body input[type=number]").forEach((x) => { x.step = "any"; x.min = "0"; x.inputMode = "decimal"; });
    const usual = `Saldo actual: ${orderMoney(balance, order)}. El pago queda asociado a la orden.`; $("#pay-hint").textContent = usual; if (!inArs) return;
    const rate = $("#f-cotizacion"), pesosField = $("#f-pesos"); let typed = false;
    const fill = () => { if (!typed) pesosField.value = Number(rate.value) > 0 ? Math.round(balance * Number(rate.value)) : ""; };
    const hint = () => {
      if ($("#f-modo").value !== "ars") { $("#pay-hint").textContent = usual; return; }
      try { const paid = Rules.pesosToUsd(pesosField.value, rate.value, balance); $("#pay-hint").textContent = paid > balance + 0.0001 ? `Son ${formatUSD(paid)} y el saldo es ${formatUSD(balance)}.` : `Se descuentan ${formatUSD(paid)}. Queda un saldo de ${formatUSD(balance - paid)}. En Caja entran ${money(pesosField.value)}.`; }
      catch (error) { $("#pay-hint").textContent = error.message; }
    };
    const setMode = (mode) => {
      $("#f-modo").value = mode; $$("[data-pay-mode]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.payMode === mode)));
      $("#f-importe").closest(".field").hidden = mode === "ars"; [rate, pesosField].forEach((x) => { x.closest(".field").hidden = mode !== "ars"; }); fill(); hint();
    };
    pesosField.addEventListener("input", () => { typed = pesosField.value !== ""; hint(); }); rate.addEventListener("input", () => { fill(); hint(); });
    $$("[data-pay-mode]").forEach((x) => x.addEventListener("click", () => setMode(x.dataset.payMode))); setMode("usd");
  }
  // Registra un pago una sola vez. "attempt" recuerda qué se mandó: si se cortó la conexión, primero revisa si ya quedó.
  async function registerPayment(order, values, attempt) {
    const inArs = values.modo === "ars", { data: payments, error: paymentReadError } = await sb.from("pagos").select("*").eq("orden_id", order.id);
    if (paymentReadError) throw paymentReadError;
    if (Rules.isVoid(order)) throw new Error("Una orden cancelada o no reparable no se cobra.");
    const saved = !attempt.uncertain || !attempt.paymentIds ? null : inArs ? (payments || []).find((x) => attempt.key && x.clave_cobro === attempt.key && Number(x.cobrado_ars) === Number(values.pesos)) : Rules.findSavedPayment(payments, attempt.paymentIds, values);
    const other = attempt.uncertain && attempt.paymentIds && !saved ? (payments || []).find((x) => !attempt.paymentIds.includes(x.id)) : null;
    if (other) throw new Error(`Ya se registró un pago de ${orderMoney(other.importe, order)} en la orden #${order.id}. Cerrá y revisala antes de cobrar de nuevo.`);
    attempt.paymentIds ||= (payments || []).map((x) => x.id);
    if (saved) return true;
    const currentBalance = Math.max(0, Math.round((Number(order.total) - (payments || []).reduce((sum, item) => sum + Number(item.importe || 0), 0)) * 100) / 100);
    if (inArs) {
      const payment = Rules.validatePayment({ medio: values.medio, importe: Rules.pesosToUsd(values.pesos, values.cotizacion, currentBalance) }, currentBalance);
      const { error } = await sb.rpc("e30_registrar_pago_pesos", { p_orden_id: order.id, p_importe_usd: payment.importe, p_medio: payment.medio, p_pesos: Number(values.pesos), p_cotizacion: Number(values.cotizacion), p_clave: attempt.key ||= crypto.randomUUID() }); if (error) throw error;
      return false;
    }
    const payment = Rules.validatePayment(values, currentBalance);
    const { error } = await sb.rpc("e30_registrar_pago", { p_orden_id: order.id, p_importe: payment.importe, p_medio: payment.medio }); if (error) throw error;
    return false;
  }
  // Un cobro del gremio se anota orden por orden. Si algo falla, al volver a tocar sigue con las que faltan.
  async function registerGuildPayment(form, values) {
    const attempt = data.attempt ||= {};
    attempt.parts ||= Rules.splitPayment(form._guildOrders(), values.importe).map((x) => ({ ...x, medio: values.medio, attempt: {}, done: false }));
    $$("#modal-body input,#modal-body select,#modal-body .segmented button").forEach((x) => { x.disabled = true; });
    for (const part of attempt.parts.filter((x) => !x.done)) {
      try { await registerPayment(part.order, { importe: part.importe, medio: part.medio }, part.attempt); part.done = true; }
      catch (error) {
        part.attempt.uncertain ||= Rules.isUncertain(error); const done = attempt.parts.filter((x) => x.done).length;
        if (done) await refresh();
        throw new Error(`Se anotaron ${done} de ${attempt.parts.length} equipos. ${part.attempt.uncertain ? "Se cortó la conexión en" : `${error.message} Fue en`} la orden #${part.order.id}. Volvé a tocar Registrar cobro: sigue con los que faltan y no repite los anotados.`);
      }
    }
    return attempt.parts.length;
  }
  // Después de un corte, busca si la orden ya quedó guardada antes de volver a mandarla.
  async function findSavedOrder(payload) {
    const attempt = data.attempt ||= {};
    attempt.lastOrderId ??= Math.max(0, ...[...data.orders, ...data.trash].map((x) => Number(x.id) || 0));
    if (!attempt.uncertain) return null;
    let query = sb.from("ordenes").select("id,cliente,modelo,falla,total").eq("negocio", "i30").gt("id", attempt.lastOrderId).order("id", { ascending: false }).limit(50);
    const { data: rows, error } = await query; if (error) throw error;
    const saved = rows.find((x) => x.cliente === payload.cliente && x.modelo === payload.modelo);
    if (!saved) return null;
    if (saved.falla !== payload.falla || Number(saved.total) !== payload.total) throw new Error(`El intento anterior se guardó como orden #${saved.id}. Cerrá esta ventana y corregila desde Editar.`);
    return saved.id;
  }
  const REPEATABLE_ACTIONS = ["save-cash", "save-stock", "stock-move", "save-sale", "add-part", "save-claim", "save-price", "save-client"];
  async function runAction(event) {
    const form = event.currentTarget; const action = form.dataset.action; if (action === "dismiss") return;
    event.preventDefault(); if (data.busy) return;
    $("#modal-error").hidden = true;
    if (data.attempt?.uncertain && REPEATABLE_ACTIONS.includes(action) && !window.confirm("El intento anterior pudo haberse guardado aunque se cortó la conexión. ¿Ya revisaste que no esté y querés guardarlo de nuevo?")) return;
    data.busy = true;
    const submitter = event.submitter; submitter?.classList.add("is-busy"); submitter?.setAttribute("aria-busy", "true");
    const fd = new FormData(form); const values = Object.fromEntries(fd.entries());
    let createdSaleId = null; let partOrderId = null; let deliveredId = null; let guildKey = null; let phoneId = null, quoteId = null;
    try {
      if (action === "save-client") {
        const payload = Rules.validateClient(values);
        const query = form.dataset.id ? sb.from("clientes").update(payload).eq("id", form.dataset.id) : sb.from("clientes").insert(payload);
        const { error } = await query; if (error) throw error;
        notice("Cliente guardado.");
      } else if (action === "create-order" || action === "update-order") {
        let client = data.clients.find((row) => row.id === values.cliente_id);
        const tipo = action === "create-order" ? (values.tipo || "Particular") : (data.currentOrder?.tipo || "Particular");
        if (action === "create-order") values.modelo = tidyModel(values.modelo);
        // Mismo nombre y mismo teléfono: es un cliente que ya existe.
        if (tipo === "Particular" && !client && phoneKey(values.nuevo_telefono).length >= 8) client = data.clients.find((row) => phoneKey(row.telefono) === phoneKey(values.nuevo_telefono) && fold(row.nombre) === fold(values.nuevo_nombre));
        if (tipo === "Particular" && !client && values.nuevo_nombre?.trim()) {
          const quickPayload = Rules.validateClient({ nombre: values.nuevo_nombre, telefono: values.nuevo_telefono, email: values.nuevo_email });
          // El id se elige acá y se reutiliza al reintentar: si el primer intento guardó, el segundo no crea otro.
          const attempt = data.attempt ||= {}; const wanted = JSON.stringify(quickPayload);
          if (attempt.clientData !== wanted) { attempt.clientData = wanted; attempt.clientId = crypto.randomUUID?.(); }
          const created = await sb.from("clientes").insert(attempt.clientId ? { ...quickPayload, id: attempt.clientId } : quickPayload).select("id,nombre,telefono").single();
          if (created.error && !(created.error.code === "23505" && attempt.clientId)) throw created.error;
          client = created.data || { id: attempt.clientId, nombre: quickPayload.nombre, telefono: quickPayload.telefono };
          data.clients.push(client);
        }
        const current = action === "update-order" ? data.currentOrder : null;
        const loose = tipo === "Particular" && !client && current && !current.cliente_id && current.cliente;
        if (loose) client = { id: null, nombre: current.cliente, telefono: current.telefono };
        if (tipo === "Particular" && !client) throw new Error("Elegí un cliente o crealo desde esta misma pantalla.");
        if (tipo === "Gremio" && !values.gremio?.trim()) throw new Error("Ingresá el nombre del técnico o comercio.");
        
        const valid = Rules.validateOrder({ ...values, sena: action === "create-order" ? values.sena : 0 });
        const payload = { cliente_id: tipo === "Particular" ? client.id : null, cliente: tipo === "Particular" ? client.nombre : values.gremio.trim(), telefono: tipo === "Particular" ? client.telefono : values.nuevo_telefono || null, negocio: valid.negocio, moneda: valid.moneda, tipo, gremio: tipo === "Gremio" ? values.gremio.trim() : null, marca: null, modelo: valid.modelo, falla: valid.falla, estado: values.estado || "Recibido", total: valid.total, notas: values.notas || null, estado_ingreso: values.estado_ingreso?.trim() || null, imei: values.imei || null, origen: values.origen && values.origen !== CLIENT_ORIGINS[0] ? values.origen : null, garantia_dias: values.garantia_dias === "Sin garantía" ? 0 : Number(values.garantia_dias || 30), garantia_condiciones: getE30Settings().warrantyTerms || DEFAULT_WARRANTY_TERMS, trabajo_realizado: values.trabajo_realizado || null };
        if (action === "create-order") {
          const saved = await findSavedOrder(payload);
          if (saved) notice("El intento anterior sí se había guardado.");
          const result = saved ? { data: saved } : await sb.rpc("e30_crear_orden", { p_orden: payload, p_sena: valid.sena, p_medio: Rules.PAYMENT_METHODS.includes(values.sena_medio) ? values.sena_medio : "Efectivo" });
          if (result.error) throw result.error;
          data.lastCreatedOrderId = result.data;
           const receptionPhoto = $("#f-order-photo")?.files?.[0];
           if (receptionPhoto) { try { await storeOrderPhoto(data.lastCreatedOrderId, receptionPhoto); } catch (photoError) { notice("La orden se creó, pero no se pudo guardar la foto: " + (photoError.message || photoError), true); } }
        } else {
          // Lo que este formulario no muestra no se toca.
          delete payload.trabajo_realizado; delete payload.garantia_condiciones; delete payload.marca;
          if (tipo === "Gremio") { payload.telefono = values.gremio_telefono?.trim() || null; delete payload.cliente_id; }
          else if (!payload.telefono && String(client.id) === String(current?.cliente_id)) payload.telefono = current.telefono || null;
          const existing = await sb.from("ordenes").select("pagos(importe)").eq("id", form.dataset.id).single();
          if (existing.error) throw existing.error;
          const paidAmount = (existing.data.pagos || []).reduce((sum, payment) => sum + Number(payment.importe || 0), 0);
          if (valid.total < paidAmount) throw new Error(`El total no puede quedar debajo de lo ya pagado (${orderMoney(paidAmount, data.currentOrder)}).`);
          if (payload.estado === "Entregado" && data.currentOrder?.estado !== "Entregado") deliveredId = form.dataset.id;
          payload.entregada = payload.estado === "Entregado" ? (data.currentOrder?.entregada || new Date().toISOString()) : null;
          const result = await sb.from("ordenes").update(payload).eq("id", form.dataset.id);
          if (result.error) throw result.error;
        }
        notice(action === "create-order" ? `Orden #${data.lastCreatedOrderId} creada.` : "Orden actualizada.");
      } else if (action === "add-part") {
        const buying = values.modo === "compra"; const partCost = Number(values.costo), partQty = Number(values.cantidad);
        if (values.costo === "" || !Number.isFinite(partCost) || partCost < 0 || !Number.isFinite(partQty) || partQty <= 0) throw new Error("Revisá el costo y la cantidad.");
        const { error } = await sb.rpc("e30_agregar_repuesto", { p_orden_id: Number(form.dataset.id), p_item_id: buying ? null : Number(values.item_id), p_descripcion: buying ? values.descripcion : null, p_cantidad: partQty, p_costo: partCost, p_medio: values.medio || "Efectivo", p_cotizacion: getBlueRate() || null });
        if (error) throw error; partOrderId = form.dataset.id; notice("Repuesto agregado y costo cargado.");
      } else if (action === "save-order-costs") {
        const fields=["costo_repuesto","costo_mano_obra","costo_otros"];const costs={};
        for(const key of fields){const n=Number(values[key]||0);if(!Number.isFinite(n)||n<0)throw new Error("Los costos deben ser números iguales o mayores a cero.");costs[key]=n;}
        costs.costo=costs.costo_repuesto+costs.costo_mano_obra+costs.costo_otros;costs.costos_cargados=true;
        const {error}=await sb.from("ordenes").update(costs).eq("id",form.dataset.id);if(error)throw error;notice("Costos guardados.");
      } else if (action === "save-price") {
        const existingPrice = data.prices.find((row) => String(row.id) === String(form.dataset.id));
         const rate=getBlueRate(), arsMode=data.settings.currencyMode==="ARS"; const entered=Number(arsMode?values.precio_ars:values.precio_usd);
         if(!rate) throw new Error("Configurá una cotización válida antes de guardar precios.");
         const usd=arsMode?entered/rate:entered; const price={marca:values.marca||"iPhone",modelo:values.modelo.trim(),servicio:values.servicio.trim(),precio:Math.round(usd*rate),precio_usd:usd,activo:existingPrice?existingPrice.activo:true};
         if(!price.modelo||!price.servicio||!Number.isFinite(entered)||entered<0) throw new Error("Completá modelo, reparación y un precio válido.");
        const query = form.dataset.id ? sb.from("precios").update(price).eq("id", form.dataset.id) : sb.from("precios").insert(price);
        const { error } = await query; if (error) throw error; notice("Precio guardado.");
      } else if(action==="save-claim"){
        const orderId=Number(values.orden_id.split(" · ")[0]);if(!orderId||!values.motivo?.trim())throw new Error("Elegí una orden y describí el motivo.");const payload={orden_id:orderId,motivo:values.motivo.trim(),estado:values.estado,diagnostico:values.diagnostico||null,resolucion:values.resolucion||null,actualizado:new Date().toISOString()};const q=form.dataset.id?sb.from("reclamos_garantia").update(payload).eq("id",form.dataset.id):sb.from("reclamos_garantia").insert(payload);const {error}=await q;if(error)throw error;notice("Reclamo guardado.");
      } else if (action === "save-fixed-costs") {
        await saveFixedCosts(fd.getAll("fijo_nombre"), fd.getAll("fijo_importe")); notice("Gastos fijos guardados.");
      } else if(action==="save-cash"){
        const amount=Number(values.importe);if(!values.concepto?.trim()||!Number.isFinite(amount)||amount<=0)throw new Error("Completá concepto e importe válido.");
        const {error}=await sb.from("caja_movimientos").insert({tipo:values.tipo,categoria:values.categoria||"General",concepto:values.concepto.trim(),importe:amount,moneda:values.moneda==="USD"?"USD":"ARS",medio:values.medio,sucursal:values.sucursal});if(error)throw error;notice("Movimiento de caja registrado.");
      } else if(action==="save-stock"){
        const payload={nombre:values.nombre.trim(),categoria:values.categoria||"Accesorios",sku:values.sku||null,cantidad:Number(values.cantidad||0),costo:Number(values.costo),precio:Number(values.precio),minimo:Number(values.minimo)};if(!payload.nombre||Object.values(payload).some(v=>typeof v==="number"&&(!Number.isFinite(v)||v<0)))throw new Error("Revisá nombre, cantidades y precios.");
        if(form.dataset.id){delete payload.cantidad;const {error}=await sb.from("stock_items").update(payload).eq("id",form.dataset.id);if(error)throw error;}else{const {data:item,error}=await sb.from("stock_items").insert(payload).select("id,cantidad,costo").single();if(error)throw error;if(Number(item.cantidad)>0){const {error:moveError}=await sb.from("stock_movimientos").insert({item_id:item.id,tipo:"Entrada",cantidad:item.cantidad,costo_unitario:item.costo,nota:"Stock inicial"});if(moveError)throw moveError;}}notice("Artículo guardado.");
      } else if(action==="stock-move"){
        const {error}=await sb.rpc("e30_stock_movimiento",{p_item_id:Number(form.dataset.id),p_tipo:values.tipo,p_cantidad:Number(values.cantidad),p_costo:Number(values.costo||0),p_nota:values.nota||null});if(error)throw error;notice("Stock actualizado.");
      } else if(action==="save-sale"){
        const itemId=Number(values.item_id.split(" · ")[0]);const amount=Number(values.cantidad);const price=Number(values.precio_unitario);if(!Number.isFinite(amount)||amount<=0||!Number.isFinite(price)||price<0)throw new Error("Revisá cantidad y precio.");
        const {data:id,error}=await sb.rpc("e30_registrar_venta",{p_venta:{sucursal:values.sucursal,cliente:values.cliente,medio:values.medio,precio_unitario:price},p_item_id:itemId,p_cantidad:amount});if(error)throw error;createdSaleId=id;notice("Venta #"+id+" registrada; stock y caja actualizados.");
      } else if (action === "save-payment") {
        const order = data.orders.find((row) => String(row.id) === String(form.dataset.id));
        if (!order) throw new Error("No se encontró la orden.");
        const saved = await registerPayment(order, values, data.attempt ||= {});
        notice(saved ? "El pago ya estaba registrado: no se duplicó." : "Pago registrado.");
      } else if (action === "guild-payment") {
        const count = await registerGuildPayment(form, values); guildKey = form.dataset.id;
        notice(`Cobro registrado en ${count === 1 ? "1 orden" : `${count} órdenes`}.`);
      }
      if (action === "restore-backup" && !await restoreBackup(form)) return;
      if (["save-phone", "sell-phone", "pay-phone"].includes(action)) { phoneId = await savePhone(action, form, values); if (!phoneId) return; }
      const quote = ["save-phone", "sell-phone"].includes(action) ? form._quote : null; if (action === "save-quote") quoteId = await saveQuote(form, values);
      if (quote && action === "save-phone") await linkQuote(quote, phoneId);
      closeModal(); await refresh();
      if (quoteId) { data.phoneTab = "presupuestos"; renderPhones(); openQuote(quoteId); }
      if (quote && action === "save-phone" && findPhone(phoneId)) { openPhoneSale(phoneId, quote); phoneId = null; }
      if (phoneId) { openPhone(phoneId); if (action === "sell-phone" && window.confirm("Venta registrada. ¿Imprimir el comprobante?")) printPhoneTicket(phoneId); }
      if (action === "create-order") {
        if (data.lastCreatedOrderId && window.confirm(`La orden #${data.lastCreatedOrderId} se creó correctamente. ¿Querés imprimir el comprobante?`)) {
          printTicket(data.lastCreatedOrderId);
        }
      }
      if (partOrderId) await openOrder(partOrderId);
      if (guildKey) openGuild(guildKey);
      if (deliveredId) openDeliveryMessage(deliveredId);
      if (action === "save-sale" && createdSaleId) printSaleTicket(createdSaleId);
    } catch (error) {
      if (Rules.isUncertain(error)) {
        (data.attempt ||= {}).uncertain = true;
        notice(["create-order", "save-payment", "save-phone", "sell-phone", "pay-phone", "restore-backup", "save-quote"].includes(action) ? "Se cortó la conexión y no sabemos si se guardó. Volvé a tocar el botón: primero revisamos para no duplicar." : "Se cortó la conexión y no sabemos si se guardó. Revisalo antes de repetir.", true);
      } else notice(error.message || "No se pudo guardar el cambio.", true);
    }
    finally { data.busy = false; submitter?.classList.remove("is-busy"); submitter?.removeAttribute("aria-busy"); }
  }
  async function updateOrderState(orderId, selectedState = null) {
    const state = selectedState || $("#detail-state")?.value;
    if (!Rules.ORDER_STATES.includes(state)) return notice("Elegí un estado válido.", true);
    const order = data.orders.find((row) => String(row.id) === String(orderId)) || data.currentOrder;
    const justDelivered = state === "Entregado" && order?.estado !== "Entregado";
    const patch = { estado: state, entregada: state === "Entregado" ? (order?.entregada || new Date().toISOString()) : null };
    const { error } = await sb.from("ordenes").update(patch).eq("id", orderId);
    if (error) return notice(`No se pudo actualizar el estado: ${error.message}`, true);
    closeModal(); await refresh(); notice(`Estado de la orden #${orderId}: ${state}.`);
    if (justDelivered) openDeliveryMessage(orderId);
  }

  function openQuickStatePicker(orderId) {
    const order = data.orders.find((row) => String(row.id) === String(orderId));
    if (!order) return;
    const options = Rules.ORDER_STATES.map((state) => `<option value="${esc(state)}" ${state === order.estado ? "selected" : ""}>${esc(state)}</option>`).join("");
    const body = `<p class="muted">Elegí el nuevo estado para <b>${esc(order.modelo || "el equipo")}</b>.</p><div class="field"><label for="quick-detail-state">Estado de reparación</label><select id="quick-detail-state">${options}</select></div>`;
    openModal(`Estado · Orden #${order.id}`, "ACTUALIZACIÓN RÁPIDA", body, '<button class="button" type="button" data-close>Cancelar</button><button class="button primary" type="button" id="quick-state-save">Guardar estado</button>');
    $("#quick-state-save").addEventListener("click", () => updateOrderState(orderId, $("#quick-detail-state").value));
  }

  async function trashOrder(orderId) {
    if (!confirm(`¿Enviar la orden #${orderId} a la papelera? Se puede restaurar después.`)) return;
    const { error } = await sb.from("ordenes").update({ borrada: new Date().toISOString() }).eq("id", orderId);
    if (error) return notice(`No se pudo mover a papelera: ${error.message}`, true);
    closeModal(); await refresh(); notice("Orden enviada a la papelera.");
  }
  async function restoreOrder(orderId) {
    const { error } = await sb.from("ordenes").update({ borrada: null }).eq("id", orderId);
    if (error) return notice(`No se pudo restaurar: ${error.message}`, true);
    closeModal(); await refresh(); notice("Orden restaurada.");
  }
  async function togglePrice(priceId, active) {
    const { error } = await sb.from("precios").update({ activo: !active }).eq("id", priceId);
    if (error) return notice(error.message, true); await refresh(); notice(active ? "Tarifa pausada." : "Tarifa activada.");
  }

  let e30QueueTimer = null;
  let e30QueueBusy = false;
  let e30QueueStarting = false;

  function isMobilePrintClient() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  }

  async function processRemotePrintQueue() {
    if (e30QueueBusy || !window.qz || !qz.websocket.isActive()) return;
    e30QueueBusy = true;
    try {
      const { data: job, error } = await sb.from("print_jobs")
        .select("id,payload,job_name")
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!job) return;
      const { data: claimed, error: claimError } = await sb.from("print_jobs")
        .update({ status: "printing", last_error: null })
        .eq("id", job.id).eq("status", "pending")
        .select("id");
      if (claimError) throw claimError;
      if (!claimed?.length) return;
      try {
        const printer = await qz.printers.find("XP-80");
        if (!printer) throw new Error("No se encontró la XP-80.");
        const config = qz.configs.create(printer, { margins: 0, jobName: job.job_name || "i30 comprobante" });
        await qz.print(config, [{ type: "html", format: "plain", data: job.payload }]);
        await qz.print(config, [{ type: "raw", format: "command", flavor: "plain", data: "\x1B" + "d" + "\x07" }]);
        await qz.print(config, [{ type: "raw", format: "command", flavor: "plain", data: "\x1D" + "V" + "\x00" }]);
        const { error: doneError } = await sb.from("print_jobs")
          .update({ status: "done", printed_at: new Date().toISOString(), last_error: null })
          .eq("id", job.id);
        if (doneError) throw doneError;
        notice("Comprobante recibido del celular e impreso.", false);
      } catch (printError) {
        await sb.from("print_jobs").update({ status: "pending", last_error: String(printError?.message || printError).slice(0, 500) }).eq("id", job.id);
        throw printError;
      }
    } catch (error) {
      console.error("E30 cola de impresión", error);
    } finally {
      e30QueueBusy = false;
    }
  }

  async function startRemotePrintReceiver() {
    if (isMobilePrintClient() || e30QueueStarting || e30QueueTimer) return;
    e30QueueStarting = true;
    try {
      if (!window.qz) throw new Error("QZ Tray todavía no está cargado.");
      if (!qz.websocket.isActive()) await qz.websocket.connect();
      const printer = await qz.printers.find("XP-80");
      if (!printer) throw new Error("No se encontró la XP-80.");
      await processRemotePrintQueue();
      e30QueueTimer = setInterval(processRemotePrintQueue, 1500);
      console.info("E30: receptor remoto de impresión activo.");
    } catch (error) {
      console.warn("E30: no se pudo iniciar el receptor remoto; se reintentará.", error);
      setTimeout(startRemotePrintReceiver, 5000);
    } finally {
      e30QueueStarting = false;
    }
  }

  const TICKET_STYLES = `
        <style>
          @page { size:80mm auto; margin:3mm; }
          * { box-sizing:border-box; }
          html,body { margin:0; padding:0; width:70mm; color:#000; background:#fff; }
          body { font:10.5px/1.32 Arial,Helvetica,sans-serif; }
          .ticket { width:100%; max-width:70mm; padding:0 1mm; color:#000; font-family:Arial,Helvetica,sans-serif; }
          .ticket-brand { text-align:center; font-size:15px; line-height:1.2; font-weight:800; margin:0 0 2px; }
          .ticket-address { text-align:center; font-size:10.5px; margin:0 0 2px; }
          .ticket-kind { text-align:center; font-size:11px; font-weight:800; letter-spacing:.7px; border-top:2px solid #000; border-bottom:1px solid #000; padding:5px 0; margin:6px 0; }
          .ticket-order { text-align:center; font-size:23px; line-height:1.1; font-weight:900; margin:7px 0 2px; }
          .ticket-date { text-align:center; font-size:10px; margin:0 0 7px; }
          .ticket-section { margin:7px 0; }
          .ticket-label { display:block; font-size:9px; font-weight:800; letter-spacing:.65px; margin:0 0 2px; }
          .ticket-value { font-size:11px; line-height:1.35; font-weight:600; overflow-wrap:anywhere; margin:0; }
          .ticket-sub { font-size:10px; font-weight:400; margin-top:2px; }
          .ticket-rule { border:0; border-top:1px dashed #000; margin:7px 0; }
          .ticket-money { border-top:1px solid #000; border-bottom:1px solid #000; padding:4px 0; margin:6px 0; }
          .ticket-money-row { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:baseline; column-gap:5px; width:100%; font-size:10px; padding:2px 0; }
          .ticket-money-row span { min-width:0; }
          .ticket-money-row strong { display:block; min-width:0; max-width:100%; text-align:right; white-space:nowrap; font-size:10px; font-variant-numeric:tabular-nums; }
          .ticket-balance { font-size:12px; font-weight:800; border-top:1px dashed #000; margin-top:3px; padding-top:4px; }
          .ticket-balance strong { font-size:12px; }
          .ticket-balance:first-child { border-top:0; margin-top:0; padding-top:2px; }
          .ticket-terms { font-size:9.5px; line-height:1.25; overflow-wrap:anywhere; margin:0 0 3px; }
          .ticket-terms-list { margin:3px 0 0; padding-left:14px; font-size:9px; line-height:1.25; }
          .ticket-terms-list li { margin:0 0 2px; padding-left:1px; }
          .ticket-sign { margin-top:10px; text-align:center; font-size:9px; }
          .ticket-sign-line { border-top:1px solid #000; width:72%; margin:44px auto 3px; }
          .ticket-thanks { text-align:center; font-size:9px; margin:8px 0 0; }
          .ticket-tracking { text-align:center; margin:8px 0 2px; padding:2mm 0 0; }
          .ticket-tracking img { display:block; width:25mm; height:25mm; margin:3px auto; image-rendering:pixelated; background:#fff; padding:1mm; }
          .ticket-tracking small { display:block; font-size:9px; margin-top:3px; }
        </style>`;
  async function printTicketWithQZ() {
    try {
      const ticket = document.querySelector("#print-area").innerHTML;
      const doc = "<html><head><meta charset='utf-8'>" + TICKET_STYLES + "</head><body>" + ticket + "</body></html>";

      if (isMobilePrintClient()) {
        const { error } = await sb.from("print_jobs").insert({ payload: doc, job_name: "i30 comprobante" });
        if (error) throw error;
        notice("Comprobante enviado a la notebook. Se imprimirá automáticamente.", false);
        return;
      }

      if (!window.qz) throw new Error("QZ Tray no está cargado en esta página.");
      if (!qz.websocket.isActive()) await qz.websocket.connect();
      const printer = await qz.printers.find("XP-80");
      if (!printer) throw new Error("No se encontró la impresora XP-80.");
      const config = qz.configs.create(printer, { margins: 0, jobName: "i30 comprobante" });
      await qz.print(config, [{ type: "html", format: "plain", data: doc }]);
      await qz.print(config, [{ type: "raw", format: "command", flavor: "plain", data: "\x1B" + "d" + "\x07" }]);
      await qz.print(config, [{ type: "raw", format: "command", flavor: "plain", data: "\x1D" + "V" + "\x00" }]);
      notice("Comprobante enviado a la XP-80.", false);
    } catch (err) {
      console.error("E30 QZ print", err);
      notice("No se pudo enviar/imprimir: " + (err?.message || err), true);
    }
  }

  function openTicketOutputPicker(orderId, type = "recepcion") {
    const label = type === "entrega" ? "comprobante de entrega" : "comprobante de recepción";
    const body = `<p class="muted">¿Cómo querés generar el ${label} de la orden #${esc(orderId)}?</p><div class="ticket-output-options"><button type="button" class="button primary" id="ticket-output-pdf">Guardar / compartir PDF</button><button type="button" class="button" id="ticket-output-print">Imprimir en XP-80</button></div>`;
    openModal(`Orden #${orderId}`, "COMPROBANTE", body, '<button class="button" type="button" data-close>Cancelar</button>');
    $("#ticket-output-pdf").addEventListener("click", () => { closeModal(); printTicket(orderId, type, "pdf"); });
    $("#ticket-output-print").addEventListener("click", () => { closeModal(); printTicket(orderId, type, "printer"); });
  }

  function ticketHeader(address, phone, social, hours) {
    const contact = [phone ? formatPhone(phone) : "", social || ""].filter(Boolean).join(" · ");
    return [address, contact, hours ? `Horario: ${hours}` : ""].filter(Boolean).map((line, i, all) => `<p class="ticket-address${i === all.length - 1 ? " ticket-address-last" : ""}">${esc(line)}</p>`).join("");
  }
  const ticketQr = (order, type, settings) => type === "entrega" ? (order.tipo === "Gremio" ? "" : settings.i30Review || "") : trackingUrl(order);
  function ticketMarkup(order, payments, type, settings, output = "printer") {
    const client = order.clientes?.nombre || order.cliente || order.gremio || "";
    const phone = order.telefono || order.clientes?.telefono || "";
    const paid = (payments || []).reduce((sum, p) => sum + Number(p.importe || 0), 0);
    const due = Rules.balance({ ...order, pagos: payments || [] });
    const brand = order.negocio === "i30" ? (settings.i30Name||"i30 | iPhone Service") : (settings.e30Name||"E30 | Técnico de celulares");
    const address = (order.negocio === "i30" ? settings.i30Address : settings.e30Address) || (order.negocio === "i30" ? "Moreno" : "Las Flores");
    const branchPhone = order.negocio === "i30" ? settings.i30Phone : settings.e30Phone;
    const branchSocial = order.negocio === "i30" ? settings.i30Social : settings.e30Social;
    const warrantyDays = order.garantia_dias == null ? 30 : Number(order.garantia_dias);
    const warrantyEnd = order.entregada && warrantyDays > 0
      ? new Date(new Date(order.entregada).getTime() + warrantyDays * 86400000).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
    const isDelivery = type === "entrega";
    const fault = isDelivery ? (order.trabajo_realizado || order.falla || "") : (order.falla || "");
    const terms = [warrantyDays === 0 ? "Trabajo sin garantía." : `Garantía: ${warrantyDays} días${isDelivery ? "" : " desde la entrega"}.`, order.garantia_condiciones || ""].filter(Boolean).join(" ");
    // En la entrega ya no van las condiciones de retiro y diagnóstico: quedaron en el comprobante de recepción.
    const standardTerms = isDelivery ? [
      "La garantía no cubre fallas ajenas a la reparación.",
      "Para hacer uso de la garantía, presentá este comprobante o tu número de orden.",
      "No nos responsabilizamos por pérdida de datos."
    ] : [
      "Este comprobante es el único válido para retirar el equipo.",
      "Pasados 30 días desde el aviso de reparación lista, podrá cobrarse estadía. A los 90 días, podrán iniciarse acciones legales para cubrir gastos.",
      "El diagnóstico puede requerir desarme. Golpes o líquidos pueden ocasionar otras fallas.",
      "La garantía no cubre fallas ajenas a la reparación.",
      "El cliente declara ser propietario del equipo y autoriza su revisión y reparación.",
      "No nos responsabilizamos por pérdida de datos. Se recomienda hacer una copia de seguridad antes de intervenir."
    ];
    const qrUrl = ticketQr(order, type, settings);
    const marcaEquipo = String(order.marca || "").trim();
    const modeloEquipo = String(order.modelo || "").trim();
    const marcaYaIncluida = marcaEquipo && modeloEquipo.toLocaleLowerCase("es-AR").startsWith(marcaEquipo.toLocaleLowerCase("es-AR"));
    const equipo = [marcaEquipo && !/^apple$/i.test(marcaEquipo) && !marcaYaIncluida ? marcaEquipo : "", modeloEquipo].filter(Boolean).join(" ");
    const orderDate = date(isDelivery ? (order.entregada || new Date().toISOString()) : order.creada);
    return `<div class="ticket">
      <div class="ticket-brand">${esc(output === "pdf" && order.negocio === "i30" ? "i30 | iPhone Service" : brand)}</div>
      ${ticketHeader(address, branchPhone, branchSocial, order.negocio === "i30" ? settings.i30Hours : "")}
      <div class="ticket-kind">${isDelivery ? "COMPROBANTE DE ENTREGA" : "COMPROBANTE DE RECEPCIÓN"}</div>
      <div class="ticket-order">ORDEN #${esc(order.id)}</div>
      ${orderDate ? `<p class="ticket-date">${isDelivery ? "Fecha de entrega" : "Fecha de recepción"}: ${orderDate}</p>` : ""}
      <hr class="ticket-rule">
      ${client || phone ? `<section class="ticket-section"><span class="ticket-label">CLIENTE</span>${client ? `<p class="ticket-value">${esc(client)}</p>` : ""}${phone ? `<p class="ticket-value ticket-sub">Tel. ${esc(formatPhone(phone))}</p>` : ""}</section>` : ""}
      ${equipo || order.imei ? `<section class="ticket-section"><span class="ticket-label">EQUIPO</span>${equipo ? `<p class="ticket-value">${esc(equipo)}</p>` : ""}${order.imei ? `<p class="ticket-value ticket-sub">IMEI: ${esc(order.imei)}</p>` : ""}</section>` : ""}
      ${!isDelivery && order.estado_ingreso ? `<section class="ticket-section"><span class="ticket-label">ESTADO DE INGRESO</span><p class="ticket-value">${esc(order.estado_ingreso)}</p></section>` : ""}
      ${fault ? `<section class="ticket-section"><span class="ticket-label">${isDelivery ? "TRABAJO REALIZADO" : "FALLA INFORMADA"}</span><p class="ticket-value">${esc(fault)}</p></section>` : ""}
      <hr class="ticket-rule">
      <span class="ticket-label">RESUMEN DE CUENTA</span>
      ${Number(order.total || 0) > 0 ? `<div class="ticket-money">
        <div class="ticket-money-row"><span>Total</span><strong>${orderMoney(order.total, order)}</strong></div>
        ${paid > 0 ? `<div class="ticket-money-row"><span>${isDelivery ? "Pagado" : "Seña"}</span><strong>${orderMoney(paid, order)}</strong></div>` : ""}
        <div class="ticket-money-row ticket-balance"><span>${due > 0 ? "Saldo" : Rules.isVoid(order) ? "Sin saldo pendiente" : "PAGADO"}</span><strong>${due > 0 ? orderMoney(due, order) : Rules.isVoid(order) ? "" : orderMoney(paid, order)}</strong></div>
      </div>` : `<div class="ticket-money"><div class="ticket-money-row ticket-balance"><span>${isDelivery ? "Sin cargo" : "A presupuestar"}</span><strong></strong></div></div>`}
      <section class="ticket-section"><span class="ticket-label">GARANTÍA Y CONDICIONES</span>
        <p class="ticket-terms">${esc(terms)}${isDelivery && warrantyEnd ? `<br><strong>Vencimiento de garantía: ${warrantyEnd}</strong>` : ""}</p>
        <ol class="ticket-terms-list">${standardTerms.map((term) => `<li>${esc(term)}</li>`).join("")}</ol>
      </section>
      <div class="ticket-sign"><div class="ticket-sign-line"></div>Firma y aclaración de conformidad</div>
      ${qrUrl ? `<hr class="ticket-rule"><div class="ticket-tracking"><div id="tracking-qr"></div><b>${isDelivery ? "¿NOS DEJÁS TU OPINIÓN?" : "SEGUIMIENTO ONLINE"}</b><small>${isDelivery ? "Escaneá y contanos en Google cómo te fue" : "Escaneá para consultar el estado de tu equipo"}</small></div>` : ""}
      <p class="ticket-thanks">Gracias por confiar en ${esc(order.negocio || brand)}.<br>Documento no válido como factura.</p>
    </div>`;
  }
  async function printTicket(orderId, type = "recepcion", output = "printer") {
    let order = data.orders.find((row) => String(row.id) === String(orderId)) || data.trash.find((row) => String(row.id) === String(orderId));
    if (!order) {
      const result = await sb.from("ordenes").select("*,pagos(id,importe,medio,creado),clientes(id,nombre,telefono)").eq("id", orderId).maybeSingle();
      if (result.error) return notice(result.error.message, true);
      order = result.data;
    }
    if (!order) return;
    const { data: payments, error } = await sb.from("pagos").select("id,importe,medio,creado").eq("orden_id", order.id).order("creado");
    if (error) return notice(error.message, true);
    const isDelivery = type === "entrega", qrUrl = ticketQr(order, type, getE30Settings());
    $("#print-area").innerHTML = ticketMarkup(order, payments || [], type, getE30Settings(), output);
    if (qrUrl && window.QRCode) {
      new QRCode($("#tracking-qr"), { text: qrUrl, width: 120, height: 120, correctLevel: QRCode.CorrectLevel.L });
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    if (output === "pdf") {
      const printArea = $("#print-area");
      printArea.classList.add("pdf-mode");
      document.body.classList.add("pdf-ticket-mode");
      const pageTitle = document.title; document.title = `Orden ${order.id} - ${isDelivery ? "Entrega" : "Recepcion"} - i30`; // nombre del PDF al compartirlo
      const cleanupPdfMode = () => {
        document.title = pageTitle;
        printArea.classList.remove("pdf-mode");
        document.body.classList.remove("pdf-ticket-mode");
      };
      window.addEventListener("afterprint", cleanupPdfMode, { once: true });
      window.setTimeout(() => window.print(), 500);
      return;
    }
    await printTicketWithQZ();
  }
  function monthStart(){const d=new Date();return new Date(d.getFullYear(),d.getMonth(),1);}
  function renderCash(){if(!$("#cash-list"))return;if(!known("cash")){$("#cash-list").innerHTML=emptyState("cash","");return;}const start=monthStart();const month=data.cash.filter(x=>x.sucursal==="i30"&&new Date(x.creado)>=start);const income=currencySums(month.filter(x=>x.tipo==="Ingreso"),x=>x.importe);const expense=currencySums(month.filter(x=>x.tipo==="Egreso"),x=>x.importe);$("#cash-income").textContent=formatCashSums(income);$("#cash-expense").textContent=formatCashSums(expense);$("#cash-net").textContent=formatCashSums({ars:income.ars-expense.ars,usd:income.usd-expense.usd});const branch=$("#cash-branch")?.value||"i30";const rows=data.cash.filter(x=>!branch||x.sucursal===branch);$("#cash-list").innerHTML=rows.map(x=>"<article class=\"order-row cash-row\"><div class=\"row-main\"><b>"+esc(x.concepto)+"</b><small>"+date(x.creado)+" · "+esc(x.categoria)+" · "+esc(x.medio)+"</small></div><b class=\"money "+(x.tipo==="Ingreso"?"is-in":"is-out")+"\">"+(x.tipo==="Ingreso"?"+":"−")+orderMoney(x.importe,x)+"</b></article>").join("")||emptyState("cash","Todavía no hay movimientos de caja.");}
  function renderStock(search=""){
    if(!$("#stock-list"))return;
    if(!known("stockItems")){$("#stock-list").innerHTML=emptyState("stockItems","");return;}
    const q=search.toLocaleLowerCase("es-AR").trim();
    const rows=data.stockItems.filter(x=>x.activo&&[x.nombre,x.categoria,x.sku].join(" ").toLocaleLowerCase("es-AR").includes(q));
    $("#stock-count").textContent=data.stockItems.filter(x=>x.activo).length;
    $("#stock-units").textContent=rows.reduce((a,x)=>a+Number(x.cantidad),0);
    $("#stock-low").textContent=data.stockItems.filter(x=>x.activo&&Number(x.cantidad)<=Number(x.minimo)).length;
    $("#stock-list").innerHTML=rows.map(x=>`<article class="order-row stock-row">
      <div class="row-main stock-product"><b>${esc(x.nombre)}</b><small>${esc(x.categoria)} · SKU ${esc(x.sku||"—")}</small></div>
      <div class="row-main stock-quantity"><b>${Number(x.cantidad)} unidades</b><small>Mínimo ${Number(x.minimo)}</small></div>
      <div class="row-main stock-prices"><b>Venta ${money(x.precio)}</b><small>Costo ${money(x.costo)}</small></div>
      <div class="price-actions stock-actions"><button class="button" data-stock-move="${x.id}">Movimiento</button><button class="button" data-stock-edit="${x.id}">Editar</button></div>
      ${Number(x.cantidad)<=Number(x.minimo)?'<span class="state-pill pending stock-low-pill">Stock bajo</span>':""}
    </article>`).join("")||emptyState("stockItems", q ? "No encontramos artículos con esa búsqueda." : "No hay artículos cargados. Agregá el primero para empezar.");
  }
  async function printSaleTicket(saleId) {
    const sale = data.sales.find((row) => String(row.id) === String(saleId));
    if (!sale) return notice("No se encontró la venta para imprimir.", true);
    const items = (sale.venta_items || []).map((line) => {
      const stockItem = data.stockItems.find((item) => String(item.id) === String(line.item_id));
      const name = line.nombre || line.concepto || stockItem?.nombre || "Artículo";
      const qty = Number(line.cantidad || 1);
      const unit = Number(line.precio_unitario ?? line.precio ?? 0);
      const subtotal = Number(line.subtotal ?? qty * unit);
      return `<div class="ticket-money-row"><span>${esc(name)} × ${qty}</span><strong>${money(subtotal)}</strong></div>`;
    }).join("");
    const brand = getE30Settings().i30Name || "i30 | iPhone Service";
    const customer = sale.cliente || "Consumidor final";
    const total = Number(sale.total || 0);
    $("#print-area").innerHTML = `<div class="ticket">
      <div class="ticket-brand">${esc(brand)}</div>
      ${ticketHeader(getE30Settings().i30Address, getE30Settings().i30Phone, getE30Settings().i30Social, getE30Settings().i30Hours)}
      <div class="ticket-kind">COMPROBANTE DE VENTA</div>
      <div class="ticket-order">VENTA #${esc(sale.id)}</div>
      <p class="ticket-date">${date(sale.creado)}</p>
      <hr class="ticket-rule">
      <section class="ticket-section"><span class="ticket-label">CLIENTE</span><p class="ticket-value">${esc(customer)}</p></section>
      <hr class="ticket-rule">
      <span class="ticket-label">DETALLE</span>
      ${items || `<p class="ticket-value">${esc(sale.concepto || "Venta")}</p>`}
      <div class="ticket-money"><div class="ticket-money-row"><span>Medio de pago</span><strong>${esc(sale.medio || "—")}</strong></div><div class="ticket-money-row ticket-balance"><span>TOTAL</span><strong>${money(total)}</strong></div></div>
      <p class="ticket-thanks">Gracias por tu compra.<br>Documento no válido como factura.</p>
    </div>`;
    await printTicketWithQZ();
  }

  function renderSales(){if(!$("#sales-list"))return;if(!known("sales")){$("#sales-list").innerHTML=emptyState("sales","");return;}const start=monthStart();const rows=data.sales.filter(x=>x.sucursal==="i30"&&new Date(x.creado)>=start);$("#sales-total").textContent=money(rows.reduce((a,x)=>a+Number(x.total),0));$("#sales-units").textContent=rows.reduce((a,x)=>a+(x.venta_items||[]).reduce((n,i)=>n+Number(i.cantidad),0),0);$("#sales-margin").textContent=money(rows.reduce((a,x)=>a+Number(x.total)-Number(x.costo_total),0));$("#sales-list").innerHTML=data.sales.filter(x=>x.sucursal==="i30").map(x=>"<article class=\"order-row sales-row\"><div class=\"row-main\"><b>Venta #"+x.id+" · "+esc(x.concepto||"Venta")+"</b><small>"+date(x.creado)+" · "+esc(x.cliente||"Consumidor final")+" · "+esc(x.medio)+"</small></div><b class=\"money\">"+orderMoney(x.total, x)+"</b><button class=\"button button-small\" type=\"button\" data-sale-ticket=\""+x.id+"\">Imprimir ticket</button></article>").join("")||emptyState("sales","Todavía no hay ventas.");}
  function openCashForm(){const body="<div class=\"form-grid\">"+selectField("Tipo","tipo",["Egreso","Ingreso"],"Egreso")+selectField("Sucursal","sucursal",Rules.BRANCHES,"i30")+formField("Categoría","categoria","Gastos del local")+selectField("Medio","medio",Rules.PAYMENT_METHODS,"Efectivo")+selectField("Moneda","moneda",["ARS","USD"],"ARS")+formField("Importe *","importe","","number")+formField("Concepto *","concepto","","text","span-2")+"</div>";openModal("Registrar movimiento","CAJA",body,actionButtons("Cancelar","Guardar movimiento"));$("#modal-form").dataset.action="save-cash";if(fixedCosts().length){$("#f-concepto").setAttribute("list","fixed-names");$("#f-concepto").insertAdjacentHTML("afterend","<datalist id=\"fixed-names\">"+fixedCosts().map(x=>"<option value=\""+esc(x.nombre)+"\"></option>").join("")+"</datalist><p class=\"muted\">Si es un gasto fijo, usá el mismo nombre: así Reportes no lo resta dos veces.</p>");}}
  function openStockForm(item=null){const body="<div class=\"form-grid\">"+formField("Nombre *","nombre",item?.nombre||"")+formField("Categoría","categoria",item?.categoria||"")+formField("SKU / código de barras","sku",item?.sku||"")+(item?"":formField("Cantidad inicial","cantidad",0,"number"))+formField("Costo unitario","costo",item?.costo??0,"number")+formField("Precio de venta","precio",item?.precio??0,"number")+formField("Avisame cuando queden","minimo",item?.minimo??1,"number")+"</div>"+(item?"<p class=\"muted\">Hay "+Number(item.cantidad)+" en stock. Para cambiar la cantidad usá Movimiento, así queda registrado.</p>":"");openModal(item?"Editar artículo":"Nuevo artículo","INVENTARIO",body,actionButtons());$("#modal-form").dataset.action="save-stock";$("#modal-form").dataset.id=item?.id||"";$("#f-categoria").setAttribute("list","stock-categories");$("#f-categoria").insertAdjacentHTML("afterend",'<datalist id="stock-categories">'+["Baterías","Módulos","Flex y pines","Tapas","Cámaras","Cargadores","Cables","Auriculares","Fundas","Accesorios"].map(x=>'<option value="'+x+'"></option>').join("")+'</datalist>');const sku=$("#f-sku");const scan=document.createElement("button");scan.type="button";scan.className="button";scan.textContent="Escanear código de barras";scan.addEventListener("click",startStockBarcodeScanner);sku.parentElement.appendChild(scan);}
  async function startStockBarcodeScanner(){
    let scanner=null;let closed=false;
    const wrap=document.createElement("dialog");wrap.style.cssText="position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;border:0;padding:20px;background:rgba(0,0,0,.96);color:white;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;z-index:2147483647";
    wrap.innerHTML='<h3>Escanear código de barras</h3><div id="e30-barcode-reader" style="width:min(92vw,560px);background:#111;border-radius:12px;overflow:hidden"></div><p>Apuntá la cámara al código de barras</p><button type="button" class="button">Cancelar</button>';document.body.appendChild(wrap);
    const close=async()=>{if(closed)return;closed=true;try{if(scanner)await scanner.stop();}catch(e){}try{if(scanner)await scanner.clear();}catch(e){}try{wrap.close();}catch(e){}wrap.remove();};
    wrap.querySelector("button").addEventListener("click",close);
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error("La cámara no está disponible. Abrí Gestión desde Safari con conexión segura.");
      if(!window.Html5Qrcode){
        await new Promise((resolve,reject)=>{const script=document.createElement("script");script.src="https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js";script.onload=resolve;script.onerror=()=>reject(new Error("No se pudo cargar el lector de códigos. Revisá la conexión."));document.head.appendChild(script);});
      }
      if(closed)return;
      wrap.showModal();
      scanner=new Html5Qrcode("e30-barcode-reader");
      const formatsToSupport=[Html5QrcodeSupportedFormats.EAN_13,Html5QrcodeSupportedFormats.EAN_8,Html5QrcodeSupportedFormats.UPC_A,Html5QrcodeSupportedFormats.UPC_E,Html5QrcodeSupportedFormats.CODE_128,Html5QrcodeSupportedFormats.CODE_39,Html5QrcodeSupportedFormats.ITF];
      await scanner.start({facingMode:"environment"},{fps:10,qrbox:{width:Math.min(300,Math.floor(window.innerWidth*.72)),height:130},formatsToSupport},async(decodedText)=>{const field=document.querySelector("#f-sku");if(field)field.value=decodedText;notice("Código leído: "+decodedText);await close();},()=>{});
    }catch(e){await close();notice(e.message||"No se pudo iniciar la cámara. Revisá los permisos del navegador.",true);}
  }
  function openStockMove(itemId){const item=data.stockItems.find(x=>String(x.id)===String(itemId));if(!item)return;const body="<p class=\"muted\">"+esc(item.nombre)+" · Stock actual: "+item.cantidad+"</p><div class=\"form-grid\">"+selectField("Movimiento","tipo",["Entrada","Salida","Ajuste"],"Entrada")+formField("Cantidad *","cantidad","1","number")+formField("Costo unitario","costo",item.costo,"number")+"<div class=\"field span-2\"><label for=\"f-nota\">Nota</label><input id=\"f-nota\" name=\"nota\"></div></div>";openModal("Movimiento de stock","ARTÍCULO #"+item.id,body,actionButtons());$("#modal-form").dataset.action="stock-move";$("#modal-form").dataset.id=item.id;}
  function openSaleForm(){const active=data.stockItems.filter(x=>x.activo&&Number(x.cantidad)>0);if(!active.length)return notice("Primero cargá artículos con stock disponible.",true);const opts=active.map(x=>x.id+" · "+x.nombre+" · "+x.cantidad+" disponibles");const body="<div class=\"form-grid\">"+selectField("Artículo *","item_id",opts,opts[0],"span-2")+formField("Cantidad *","cantidad","1","number")+formField("Precio unitario","precio_unitario",active[0].precio,"number")+formField("Cliente (opcional)","cliente")+selectField("Sucursal","sucursal",Rules.BRANCHES,"i30")+selectField("Medio de pago","medio",Rules.PAYMENT_METHODS,"Efectivo")+"</div><p class=\"muted\">Al confirmar se descuenta el stock y se registra el ingreso en caja.</p>";openModal("Nueva venta","VENTAS",body,actionButtons("Cancelar","Registrar venta"));$("#modal-form").dataset.action="save-sale";$("#f-item_id").addEventListener("change",()=>{const id=$("#f-item_id").value.split(" · ")[0];const item=active.find(x=>String(x.id)===id);if(item)$("#f-precio_unitario").value=item.precio;});}
  function renderClaims(){if(!$("#claims-list"))return;$("#claims-list").innerHTML=data.claims.filter(x=>x.ordenes?.negocio==="i30").map(x=>"<article class=\"order-row\"><div class=\"row-main\"><b>Reclamo #"+x.id+" · Orden #"+x.orden_id+"</b><small>"+esc(x.ordenes?.modelo||"Equipo")+" · "+esc(x.ordenes?.cliente||x.ordenes?.gremio||"Cliente")+" · "+date(x.creado)+"</small></div><span class=\"state-pill pending\">"+esc(x.estado)+"</span><div class=\"price-actions\"><button class=\"button\" data-claim-edit=\""+x.id+"\">Abrir</button></div></article>").join("")||emptyState("claims","No hay reclamos cargados.");}
  // Reportes: todo se muestra en pesos; los dólares se pasan a la cotización vigente y se aclara al lado.
  const period = { mode: "mes", offset: 0, from: "", to: "" };
  const isMoney = (value) => Number.isFinite(value);
  const pesos = (value) => isMoney(value) ? money(value) : "Falta el dólar";
  const inPesos = (sums) => Rules.toPesos(sums, getBlueRate());
  const shortDay = (value) => new Date(value).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
  let drills = {}; // cada número de Reportes guarda acá las órdenes o movimientos que lo forman
  const drillButton = (key, text, className = "") => `<button type="button" class="drill ${className}" data-drill="${esc(key)}">${text}</button>`;
  const rowKind = (x) => x.phone ? "phone" : "costo_total" in x ? "sale" : "negocio" in x ? "order" : "cash";
  const profitOf = (x) => "costo_total" in x ? Number(x.total || 0) - Number(x.costo_total || 0) : Rules.orderProfit(x);
  function reportFor(range) { return Rules.financeReport({ orders: data.orders, cash: data.cash, sales: data.sales, phones: phoneSales(), fixedCosts: fixedCosts(), start: range.start, end: range.end, rate: getBlueRate() }); }
  function periodLabel({ start, end }) {
    const last = new Date(end.getTime() - 1);
    if (period.mode === "mes") { const label = start.toLocaleDateString("es-AR", { month: "long", year: "numeric" }); return label.charAt(0).toUpperCase() + label.slice(1); }
    if (period.mode === "hoy") return period.offset === 0 ? "Hoy" : shortDay(start);
    return `${shortDay(start)} al ${shortDay(last)}`;
  }
  const currentRange = () => Rules.periodRange(period.mode, period.offset, new Date(), period.from, period.to);
  function renderPendingCosts() {
    $("#pending-costs-list").innerHTML = data.orders.filter(x => x.negocio === "i30" && x.estado === "Entregado" && !x.costos_cargados).sort((a,b) => new Date(b.entregada || b.creada) - new Date(a.entregada || a.creada)).map(x => `<article class="order-row"><div class="row-main"><b>Orden #${x.id} · ${esc(x.modelo || "Equipo")}</b><small>${esc(x.cliente || x.gremio || "Cliente")} · ${orderMoney(x.total, x)} · Entregada ${date(x.entregada)}</small></div><span class="state-pill pending">Costos pendientes</span><div class="price-actions"><button class="button primary" type="button" data-add-part="${x.id}">＋ Repuesto</button><button class="button" data-costs="${x.id}">Sin repuesto / otros</button></div></article>`).join("") || emptyState("orders", "No hay costos pendientes de completar.");
  }
  function renderReports() {
    if (!$("#report-body")) return;
    renderPendingCosts();
    const range = currentRange();
    $$("[data-period]").forEach((x) => { const on = x.dataset.period === period.mode; x.classList.toggle("active", on); x.setAttribute("aria-pressed", String(on)); });
    $("#report-range").hidden = period.mode !== "rango"; $("#report-prev").hidden = $("#report-next").hidden = period.mode === "rango";
    $("#report-month").textContent = periodLabel(range);
    $("#report-next").disabled = range.current;
    const oldest = data.orders.reduce((min, x) => Math.min(min, new Date(x.creada).getTime()), Infinity);
    $("#report-prev").disabled = !(oldest < range.start.getTime());
    const ready = known("orders", "sales", "cash");
    $("#report-body").hidden = !ready; $("#report-state").innerHTML = ready ? "" : `<div class="panel">${emptyState(["orders", "sales", "cash"], "")}</div>`;
    if (!ready) return;
    drills = {};
    const f = reportFor(range);
    renderAccounts(f, range, oldest); renderMonthGoal(f, range.current, range.current && period.mode === "mes"); renderUncosted(f); renderDebts(); renderBuckets(f, range); renderGroups(f);
    const arrived = data.orders.filter((x) => x.negocio === "i30" && new Date(x.creada) >= range.start && new Date(x.creada) < range.end);
    renderOrigins(arrived.filter((x) => !Rules.isVoid(x)));
    const rate = getBlueRate(); $("#report-note").textContent = `Los trabajos se cuentan por fecha de entrega. ${rate ? `Los dólares se pasan a pesos a ${money(rate)}, la cotización actual.` : "Falta la cotización del dólar: lo que esté en dólares no se puede pasar a pesos."}`;
  }
  function renderAccounts(f, range, oldest) {
    const before = reportFor(range.before), comparable = oldest < range.before.start.getTime() + 3 * 86400000;
    const against = { hoy: "el día anterior", semana: "la semana anterior", mes: range.before.start.toLocaleDateString("es-AR", { month: "long" }), rango: "el período anterior" }[period.mode] + (range.current && ["semana", "mes"].includes(period.mode) ? " a esta altura" : "");
    const compare = (now, old, had) => { const diff = now - old; return comparable && had && isMoney(diff) ? `<p class="report-compare ${diff >= 0 ? "goal-ok" : "goal-missing"}">${diff >= 0 ? "▲" : "▼"} ${money(Math.abs(diff))} ${diff >= 0 ? "más" : "menos"} que ${against}</p>` : ""; };
    const line = (label, value, key, sign = "") => `<div class="account-line"><span>${label}</span>${drillButton(key, `${value ? sign : ""}${pesos(value)}`)}</div>`;
    const cashMoney = (x) => x.importe;
    drills.collected = { title: "Cobrado", rows: f.income, amount: cashMoney };
    drills.parts = { title: "Repuestos y equipos comprados", note: "Salidas de Caja por repuestos, stock o iPhones para vender. En la ganancia no se restan otra vez: ya están en el costo de cada orden o de cada venta.", rows: f.parts, amount: cashMoney };
    drills.expenses = { title: "Gastos del negocio pagados", rows: f.expenses, amount: cashMoney };
    drills.jobs = { title: "Trabajos entregados con costo", rows: f.costed, amount: (x) => x.total };
    drills.costs = { title: "Repuestos y costos de esos trabajos", rows: f.costed.filter((x) => Number(x.costo)), amount: (x) => x.costo };
    drills.gross = { title: "Ganancia por trabajo", note: "Precio menos costos de cada trabajo, accesorio e iPhone vendido.", rows: [...f.costed, ...f.sales, ...f.phones], amount: profitOf };
    drills.sales = { title: "Accesorios vendidos", note: "Precio de venta menos costo.", rows: f.sales, amount: profitOf };
    drills.phones = { title: "iPhones vendidos", note: "Precio de venta menos lo que te costó.", rows: f.phones, amount: profitOf };
    drills.fixed = { title: "Gastos fijos", note: `Se cuentan ${money(f.profit.fixed)} según lo cargado en Gastos fijos y los días del período. Estos pagos de Caja no se restan otra vez:`, rows: f.fixedPaid, amount: cashMoney, empty: "Todavía no hay pagos de gastos fijos en Caja en este período." };
    drills.others = { title: "Otros gastos", note: "Salidas de Caja que no son repuestos ni gastos fijos. Si alguna es un gasto fijo, registrala con el mismo nombre para no restarla dos veces.", rows: f.otherCosts, amount: cashMoney };
    const p = f.profit, c = f.cash, result = Rules.profitResult(p.net, range.current && period.mode === "mes");
    $("#report-cash").innerHTML = `<h2>Plata en caja</h2><p class="muted">Lo que entró y salió de verdad.</p>${line("Cobrado", c.collected, "collected")}${line(data.phonesOn ? "Repuestos y equipos" : "Repuestos comprados", c.parts, "parts", "− ")}${line("Gastos del negocio", c.expenses, "expenses", "− ")}<div class="account-total"><span>Queda en caja</span><strong class="${c.left < 0 ? "goal-missing" : ""}">${pesos(c.left)}</strong></div>${compare(c.collected, before.cash.collected, before.income.length).replace("más que", "más cobrados que").replace("menos que", "menos cobrados que")}`;
    $("#report-profit").innerHTML = `<h2>Ganancia${f.uncosted.length ? " parcial" : ""}</h2><p class="muted">Lo que dejaron los trabajos entregados.</p>${line(`${f.costed.length === 1 ? "1 trabajo entregado" : `${f.costed.length} trabajos entregados`}`, p.jobsTotal, "jobs")}${line("Repuestos y costos", p.jobsCost, "costs", "− ")}${f.sales.length ? line("Accesorios", p.salesTotal - p.salesCost, "sales", "+ ") : ""}${f.phones.length ? line(f.phones.length === 1 ? "1 iPhone vendido" : `${f.phones.length} iPhones vendidos`, p.phonesTotal - p.phonesCost, "phones", p.phonesTotal >= p.phonesCost ? "+ " : "") : ""}<div class="account-line account-subtotal"><span>Ganancia por trabajo</span>${drillButton("gross", pesos(p.gross))}</div>${line("Gastos fijos", p.fixed, "fixed", "− ")}${line("Otros gastos", p.others, "others", "− ")}<div class="account-total"><span>${result.label}</span><strong class="${{ bad: "goal-missing", good: "goal-ok" }[result.tone] || ""}">${pesos(result.value)}</strong></div>${compare(p.gross, before.profit.gross, before.costed.length).replace("más que", "más por trabajo que").replace("menos que", "menos por trabajo que")}`;
  }
  function renderUncosted(f) {
    const all = data.orders.filter((x) => x.negocio === "i30" && x.estado === "Entregado" && !x.costos_cargados), box = $("#report-uncosted"); box.hidden = !all.length; if (!all.length) return;
    drills.uncosted = { title: "Trabajos sin costo cargado", rows: f.uncosted, amount: (x) => x.total };
    const now = f.uncosted.length, rest = all.length - now;
    box.innerHTML = `<div>${now ? `<b>${now === 1 ? "1 trabajo entregado" : `${now} trabajos entregados`} sin costo cargado en este período.</b> ${drillButton("uncosted", formatCashSums(currencySums(f.uncosted, (x) => x.total)))} no están en la ganancia.` : "<b>Este período tiene todos los costos cargados.</b>"}${rest ? ` ${now ? "Hay" : "Quedan"} ${rest} más de otras fechas.` : ""}</div><button type="button" class="button" data-report-costs>Completar costos</button>`;
  }
  function renderDebts() {
    const { people, inShop } = Rules.debtors([...data.orders, ...phoneSales()]), total = people.reduce((sum, x) => ({ ars: sum.ars + x.owed.ars, usd: sum.usd + x.owed.usd }), { ars: 0, usd: 0 });
    people.forEach((x) => { drills[`debt-${x.key}`] = { title: `Debe ${x.name}`, rows: x.rows, amount: Rules.balance }; });
    drills.shop = { title: "Saldos de equipos en el taller", note: "Se cobran cuando el cliente retira.", rows: inShop, amount: Rules.balance };
    $("#report-debts").innerHTML = (people.length ? `<p><b class="debt-total">${formatCashSums(total)}</b> <span class="muted">de ${people.length === 1 ? "1 cliente" : `${people.length} clientes`}</span></p>${people.map((x) => { const days = daysSince(x.since); return `<div class="account-line"><span><b>${esc(x.name)}</b><small>${x.guild ? "Gremio · " : ""}${x.rows.length === 1 ? "1 equipo" : `${x.rows.length} equipos`} · desde el ${shortDay(x.since)} (${days === 0 ? "hoy" : days === 1 ? "1 día" : `${days} días`})</small></span>${drillButton(`debt-${x.key}`, formatCashSums(x.owed))}</div>`; }).join("")}` : '<p class="muted">Nadie te debe equipos ya entregados.</p>')
      + (inShop.length ? `<div class="account-line account-subtotal"><span>Por cobrar al retirar<small>${inShop.length === 1 ? "1 equipo" : `${inShop.length} equipos`} en el taller</small></span>${drillButton("shop", formatCashSums(currencySums(inShop, Rules.balance)))}</div>` : "");
  }
  function renderBuckets(f, range) {
    const days = Math.round((range.end - range.start) / 86400000), box = $("#report-weeks").closest(".report-block"); box.hidden = days < 2; if (days < 2) return;
    const step = days <= 7 ? 1 : days <= 92 ? 7 : 31; $("#report-weeks-title").textContent = step === 1 ? "Ganancia por día" : step === 7 ? "Ganancia por semana" : "Ganancia por mes";
    const buckets = [], at = (n) => new Date(range.start.getFullYear(), range.start.getMonth(), range.start.getDate() + n);
    if (step === 31) for (let from = range.start; from < range.end;) { const to = new Date(Math.min(range.end, new Date(from.getFullYear(), from.getMonth() + 1, 1))); buckets.push({ from, to }); from = to; }
    else for (let n = 0; n < days; n += step) buckets.push({ from: at(n), to: at(Math.min(days, n + step)) });
    buckets.forEach((x, i) => {
      const inside = (value) => { const d = new Date(value); return d >= x.from && d < x.to; };
      x.rows = f.costed.filter((o) => inside(Rules.deliveredAt(o))); const sales = [...f.sales, ...f.phones].filter((o) => inside(o.creado));
      x.value = inPesos(currencySums(x.rows, Rules.orderProfit)) + inPesos(currencySums(sales, (o) => Number(o.total || 0) - Number(o.costo_total || 0)));
      const day = (v) => v.toLocaleDateString("es-AR", { day: "numeric", month: "numeric" }); x.label = step === 1 ? x.from.toLocaleDateString("es-AR", { weekday: "short", day: "numeric" }) : step === 31 ? x.from.toLocaleDateString("es-AR", { month: "short", year: "2-digit" }) : `${day(x.from)} al ${day(new Date(x.to - 1))}`;
      x.key = `bucket-${i}`; drills[x.key] = { title: `Ganancia · ${x.label}`, rows: [...x.rows, ...sales], amount: profitOf };
    });
    if (buckets.some((x) => !isMoney(x.value))) { $("#report-weeks").innerHTML = '<p class="muted">Falta la cotización del dólar.</p>'; return; }
    if (!buckets.some((x) => x.value)) { $("#report-weeks").innerHTML = '<p class="muted">Todavía no hay trabajos entregados con costos cargados.</p>'; return; }
    const top = Math.max(...buckets.map((x) => x.value), 1), now = new Date();
    $("#report-weeks").innerHTML = buckets.map((x) => `<div class="week-row"><span>${x.label}</span><div class="week-track"><i style="width:${Math.max(0, x.value / top * 100)}%"></i></div>${x.from > now ? "<b>—</b>" : drillButton(x.key, money(x.value))}</div>`).join("");
  }
  function renderGroups(f) {
    const by = $("#report-group").value, groups = Rules.groupProfit(f.costed, by, getBlueRate()), box = $("#report-types");
    groups.forEach((g, i) => { drills[`group-${i}`] = { title: g.name, rows: g.rows, amount: Rules.orderProfit }; });
    box.innerHTML = groups.length ? `<table class="report-table"><thead><tr><th scope="col">${esc($("#report-group").selectedOptions[0].textContent)}</th><th scope="col">Cant.</th><th scope="col">Promedio</th><th scope="col">Ganancia</th></tr></thead><tbody>${groups.map((g, i) => `<tr><th scope="row">${esc(g.name)}</th><td>${g.count}</td><td>${pesos(g.average)}</td><td>${drillButton(`group-${i}`, pesos(g.profit))}</td></tr>`).join("")}</tbody></table>` : '<p class="muted">No hay trabajos entregados con costos cargados en este período.</p>';
  }
  function openDrill(key) {
    const drill = drills[key]; if (!drill) return;
    const rows = [...drill.rows].sort((a, b) => new Date(b.creado || Rules.deliveredAt(b)) - new Date(a.creado || Rules.deliveredAt(a)));
    const row = (x) => {
      const kind = rowKind(x), amount = orderMoney(drill.amount(x), x), id = kind === "order" ? x.id : kind === "phone" ? null : x.orden_id;
      const title = kind === "order" ? `#${x.id} · ${esc(x.modelo || "Equipo")}` : kind === "phone" ? esc(x.concepto) : kind === "sale" ? `Venta #${x.id} · ${esc(x.concepto || "Venta")}` : esc(x.concepto || x.categoria || "Movimiento");
      const detail = kind === "order" ? `${esc(orderPerson(x))} · ${x.entregada ? `entregada ${shortDay(x.entregada)}` : `ingresó ${shortDay(x.creada)}`}` : kind === "phone" ? `${esc(x.cliente)} · vendido ${shortDay(x.creado)}` : `${shortDay(x.creado)} · ${esc(x.categoria || x.medio || "")}`;
      const inner = `<span><b>${title}</b><small>${detail}</small></span><b class="money">${amount}</b>`;
      if (kind === "phone") return `<button type="button" class="drill-row" data-phone="${x.id}">${inner}</button>`;
      return id ? `<button type="button" class="drill-row" data-open-order="${id}">${inner}</button>` : `<div class="drill-row">${inner}</div>`;
    };
    openModal(drill.title, periodLabel(currentRange()).toUpperCase(), `${drill.note ? `<p class="muted">${esc(drill.note)}</p>` : ""}<div class="drill-list">${rows.map(row).join("") || `<p class="muted">${esc(drill.empty || "No hay nada en este período.")}</p>`}</div>${rows.length ? `<div class="account-total"><span>Total</span><strong>${formatCashSums(currencySums(rows, drill.amount))}</strong></div>${currencySums(rows, drill.amount).usd ? `<p class="muted">Todo en pesos: ${pesos(inPesos(currencySums(rows, drill.amount)))}</p>` : ""}` : ""}`, '<button class="button" type="button" data-close>Cerrar</button>');
    delete $("#modal-form").dataset.action;
  }
  // Cierre: los mismos números de la pantalla, en PDF o Excel.
  function closingData() {
    const range = currentRange(), f = reportFor(range), rate = getBlueRate(), debts = Rules.debtors([...data.orders, ...phoneSales()]), p = f.profit, c = f.cash;
    return { range, f, rate, debts, title: periodLabel(range), accounts: [
      ["Plata en caja", [["Cobrado", c.collected], ["Repuestos comprados", -c.parts], ["Gastos del negocio", -c.expenses], ["Queda en caja", c.left]]],
      [`Ganancia${f.uncosted.length ? " parcial" : ""}`, [["Trabajos entregados", p.jobsTotal], ["Repuestos y costos", -p.jobsCost], ["Accesorios, precio menos costo", p.salesTotal - p.salesCost], ...(f.phones.length ? [["iPhones, precio menos costo", p.phonesTotal - p.phonesCost]] : []), ["Gastos fijos", -p.fixed], ["Otros gastos", -p.others], ["Queda de ganancia", p.net]]],
    ] };
  }
  const closingNotes = ({ f, rate, range }) => [`Emitido el ${shortDay(new Date())}.${range.current ? " El período todavía no terminó." : ""}`, rate ? `Dólares convertidos a ${money(rate)}.` : "Falta la cotización del dólar.", f.uncosted.length ? `${f.uncosted.length} trabajos entregados sin costo cargado no están en la ganancia.` : ""].filter(Boolean);
  function exportClosingPdf() {
    if (!known("orders", "sales", "cash")) return notice("Esperá a que terminen de cargar los datos.", true);
    const closing = closingData(), { f, debts } = closing, table = (head, rows) => rows.length ? `<table><thead><tr>${head.map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "<p>Sin datos.</p>";
    const area = $("#print-area"), pageTitle = document.title;
    area.innerHTML = `<div class="report-print"><h1>${esc(data.settings.i30Name || "i30")}</h1><p class="report-print-title">Cierre · ${esc(closing.title)}</p><div class="report-print-accounts">${closing.accounts.map(([name, lines]) => `<section><h2>${name}</h2>${lines.map(([label, value], i) => `<p class="${i === lines.length - 1 ? "total" : ""}"><span>${label}</span><b>${pesos(value)}</b></p>`).join("")}</section>`).join("")}</div>
      <h2>Ganancia por tipo de trabajo</h2>${table(["Trabajo", "Cantidad", "Promedio", "Ganancia"], Rules.groupProfit(f.costed, "trabajo", closing.rate).map((g) => [g.name, g.count, pesos(g.average), pesos(g.profit)]))}
      <h2>Quién debe</h2>${table(["Cliente", "Equipos", "Desde", "Debe"], debts.people.map((x) => [x.name, x.rows.length, shortDay(x.since), formatCashSums(x.owed)]))}
      <h2>Trabajos entregados</h2>${table(["Orden", "Entrega", "Equipo", "Cliente", "Total", "Costo", "Ganancia"], f.delivered.map((x) => [`#${x.id}`, shortDay(Rules.deliveredAt(x)), x.modelo || "", orderPerson(x), orderMoney(x.total, x), x.costos_cargados ? orderMoney(x.costo, x) : "Sin cargar", x.costos_cargados ? orderMoney(Rules.orderProfit(x), x) : "—"]))}
      ${f.phones.length ? `<h2>iPhones vendidos</h2>${table(["Fecha", "Equipo", "Cliente", "Precio", "Costo", "Ganancia"], f.phones.map((x) => [shortDay(x.creado), x.concepto, x.cliente || "", orderMoney(x.total, x), orderMoney(x.costo_total, x), orderMoney(profitOf(x), x)]))}` : ""}
      <p class="report-print-note">${esc(closingNotes(closing).join(" "))}</p></div>`;
    area.classList.add("pdf-mode"); document.body.classList.add("pdf-ticket-mode"); document.title = `Cierre ${closing.title} - i30`.replace(/\//g, "-");
    window.addEventListener("afterprint", () => { document.title = pageTitle; area.classList.remove("pdf-mode"); document.body.classList.remove("pdf-ticket-mode"); }, { once: true });
    window.setTimeout(() => window.print(), 300);
  }
  function exportClosingExcel() {
    if (!known("orders", "sales", "cash")) return notice("Esperá a que terminen de cargar los datos.", true);
    const closing = closingData(), { f, debts } = closing, bold = (row) => row.map((v) => ({ v, bold: true })), number = (v) => Number(v) || 0;
    const sheets = [
      { name: "Resumen", widths: [38, 18], rows: [bold([`Cierre · ${closing.title}`]), [], ...closing.accounts.flatMap(([name, lines]) => [bold([name, "Pesos"]), ...lines.map(([label, value], i) => i === lines.length - 1 ? bold([label, value]) : [label, value]), []]), ...closingNotes(closing).map((x) => [x])] },
      { name: "Trabajos", widths: [9, 12, 22, 26, 13, 26, 9, 14, 14, 14, 14], rows: [bold(["Orden", "Entrega", "Equipo", "Cliente", "Tipo", "Trabajo", "Moneda", "Total", "Costo", "Ganancia", "Saldo"]), ...f.delivered.map((x) => [`#${x.id}`, new Date(Rules.deliveredAt(x)), x.modelo || "", orderPerson(x), x.tipo || "Particular", x.falla || "", x.moneda || "ARS", number(x.total), x.costos_cargados ? number(x.costo) : "Sin cargar", x.costos_cargados ? Rules.orderProfit(x) : "", Rules.balance(x)])] },
      ...(f.phones.length ? [{ name: "iPhones", widths: [12, 30, 26, 9, 14, 14, 14, 14], rows: [bold(["Fecha", "Equipo", "Cliente", "Moneda", "Precio", "Costo", "Ganancia", "Saldo"]), ...f.phones.map((x) => [new Date(x.creado), x.concepto, x.cliente || "", x.moneda, x.total, x.costo_total, profitOf(x), Rules.balance(x)])] }] : []),
      { name: "Caja", widths: [12, 10, 34, 20, 15, 9, 14, 22], rows: [bold(["Fecha", "Tipo", "Concepto", "Categoría", "Medio", "Moneda", "Importe", "En el cierre"]), ...[[f.income, "Cobrado"], [f.parts, "Repuestos comprados"], [f.fixedPaid, "Gasto fijo"], [f.otherCosts, "Otro gasto"]].flatMap(([rows, label]) => rows.map((x) => [x, label])).sort((a, b) => new Date(a[0].creado) - new Date(b[0].creado)).map(([x, label]) => [new Date(x.creado), x.tipo, x.concepto || "", x.categoria || "", x.medio || "", x.moneda || "ARS", x.tipo === "Egreso" ? -number(x.importe) : number(x.importe), label])] },
      { name: "Quién debe", widths: [28, 10, 12, 16, 16], rows: [bold(["Cliente", "Equipos", "Desde", "Debe en pesos", "Debe en dólares"]), ...debts.people.map((x) => [x.name, x.rows.length, new Date(x.since), x.owed.ars, x.owed.usd])] },
    ];
    const url = URL.createObjectURL(new Blob([G30Xlsx.build(sheets)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a"); link.href = url; link.download = `Cierre ${closing.title} - i30.xlsx`.replace(/\//g, "-"); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    notice("Cierre descargado en Excel.");
  }
  function fixedCosts() { return Array.isArray(data.settings.fixedCosts) ? data.settings.fixedCosts : []; }
  function renderMonthGoal(f, current, monthInProgress) {
    const box = $("#month-goal"); if (!box) return;
    if (!fixedCosts().length) { box.innerHTML = '<p class="muted">Cargá tus gastos fijos para ver cuánto te queda de verdad.</p>'; return; }
    const total = f.profit.fixed + f.profit.others, earned = f.profit.gross;
    if (!isMoney(earned) || !isMoney(total)) { box.innerHTML = ""; return; }
    const missing = total - earned, percent = total > 0 ? Math.max(0, Math.min(100, Math.round(earned / total * 100))) : 100;
    const average = f.costed.length ? (f.profit.jobsTotal - f.profit.jobsCost) / f.costed.length : 0;
    const jobsLeft = current && missing > 0 && average > 0 ? Math.ceil(missing / average) : 0;
    box.innerHTML = `<div class="goal-bar" role="img" aria-label="${percent}% de los gastos cubierto"><i style="width:${percent}%"></i></div><div class="goal-line"><span>${percent}% de los gastos cubierto</span><b class="${missing > 0 ? (monthInProgress ? "" : "goal-missing") : "goal-ok"}">${missing > 0 ? "Falta" : "Te queda"} ${money(Math.abs(missing))}</b></div>${jobsLeft ? `<p class="muted">Son unos ${jobsLeft} trabajos más, al promedio de ${money(average)} por trabajo.</p>` : ""}`;
  }
  function renderOrigins(orders) {
    const box = $("#origin-report"); if (!box) return;
    const groups = new Map();
    orders.filter((x) => x.tipo !== "Gremio").forEach((x) => { const key = x.origen || "Sin indicar"; groups.set(key, [...(groups.get(key) || []), x]); });
    box.innerHTML = [...groups].sort((a, b) => b[1].length - a[1].length).map(([name, rows]) => `<div class="origin-row"><b>${esc(name)}</b><span>${rows.length} ${rows.length === 1 ? "orden" : "órdenes"}</span><span>${formatCashSums(currencySums(rows, x => x.total))}</span></div>`).join("") || '<div class="empty-state">Todavía no hay órdenes de clientes particulares este mes.</div>';
  }
  function fixedCostRow(item = {}) { return `<div class="fixed-cost-row"><input name="fijo_nombre" aria-label="Gasto" placeholder="Ej. Alquiler del local" value="${esc(item.nombre || "")}"><input name="fijo_importe" type="number" min="0" step="any" inputmode="decimal" aria-label="Importe mensual en pesos" placeholder="$ por mes" value="${esc(item.importe ?? "")}"><button class="icon-button" type="button" data-remove-fixed aria-label="Quitar gasto">×</button></div>`; }
  function openFixedCostsForm() {
    const items = fixedCosts();
    openModal("Gastos fijos mensuales", "REPORTES", `<p class="muted">En pesos por mes. Esto sirve para la cuenta de Reportes; cuando pagues cada gasto, registralo también en Caja.</p><div id="fixed-cost-rows">${(items.length ? items : [{}]).map(fixedCostRow).join("")}</div><button class="button" type="button" id="fixed-cost-add">＋ Agregar gasto</button>`, actionButtons());
    $("#modal-form").dataset.action = "save-fixed-costs";
    $("#fixed-cost-add").addEventListener("click", () => $("#fixed-cost-rows").insertAdjacentHTML("beforeend", fixedCostRow()));
    $("#fixed-cost-rows").addEventListener("click", (event) => event.target.closest("[data-remove-fixed]")?.parentElement.remove());
  }
  async function saveFixedCosts(names, amounts) {
    const items = names.map((name, i) => ({ nombre: String(name).trim(), importe: Number(amounts[i] || 0), vacio: !String(name).trim() && !amounts[i] })).filter((x) => !x.vacio).map(({ nombre, importe }) => ({ nombre, importe }));
    if (items.some((x) => !x.nombre || !Number.isFinite(x.importe) || x.importe <= 0)) throw new Error("Cada gasto necesita nombre e importe mayor a cero.");
    await storeSettings((saved) => ({ ...saved, fixedCosts: items })); renderSettingsExtras();
  }
  function openClaimForm(claim=null){const orderOpts=data.orders.filter(x=>x.negocio==="i30"&&(x.estado==="Entregado"||Number(x.garantia_dias)>0)).map(x=>String(x.id)+" · "+x.modelo+" · "+(x.cliente||x.gremio||"Cliente"));const body="<div class=\"form-grid\">"+selectField("Orden *","orden_id",orderOpts,claim?String(claim.orden_id)+" · "+(claim.ordenes?.modelo||""):"") +formField("Motivo del reclamo *","motivo",claim?.motivo||"","text","span-2")+selectField("Estado","estado",["Abierto","En revisión","Aprobado","Rechazado","Resuelto"],claim?.estado||"Abierto")+formField("Diagnóstico","diagnostico",claim?.diagnostico||"","text","span-2")+formField("Resolución","resolucion",claim?.resolucion||"","text","span-2")+"</div>";openModal(claim?"Reclamo #"+claim.id:"Nuevo reclamo","GARANTÍA",body,actionButtons());$("#modal-form").dataset.action="save-claim";$("#modal-form").dataset.id=claim?.id||"";}
  function bindEvents() {
    $$("[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
    $("#login-form").addEventListener("submit", async (event) => {
      event.preventDefault(); $("#login-error").textContent = "";
      const { error } = await sb.auth.signInWithPassword({ email: $("#login-email").value.trim(), password: $("#login-password").value });
      if (error) $("#login-error").textContent = /invalid login/i.test(error.message) ? "El email o la contraseña no son correctos." : Rules.isUncertain(error) ? "No hay conexión. Revisá internet y volvé a intentar." : `No se pudo iniciar sesión: ${error.message}`;
    });
    $("#sign-out").addEventListener("click", async () => { if (confirmLeaveSettings()) await sb.auth.signOut(); });
    $("#new-order").addEventListener("click", () => openOrderForm());
    $("#home-new-order").addEventListener("click", () => openOrderForm());
    $("#phone-add").addEventListener("click", () => openPhoneForm()); $("#quote-add").addEventListener("click", () => openQuoteForm()); $("#phones-copy").addEventListener("click", copyPhoneList); $("#sell-phone").addEventListener("click", () => setView("iphones"));
    $$("[data-phone-tab]").forEach((x) => x.addEventListener("click", () => { data.phoneTab = x.dataset.phoneTab; renderPhones(); }));
    $("#home-price-search").addEventListener("input", (event) => renderHomePriceSearch(event.target.value));
    $("#home-blue-usd").addEventListener("input", updateBlueConversion);
    $("#home-restock-send").addEventListener("click", sendRestockList);
    $("#day-hide").addEventListener("click", () => { amountsHidden = !amountsHidden; try { localStorage.setItem("gestion30_hide_amounts", amountsHidden ? "1" : "0"); } catch { /* sin almacenamiento */ } renderDashboard(); });
    $("#day-bars").addEventListener("click", (event) => { const bar = event.target.closest("[data-day-text]"); if (bar) $("#day-detail").textContent = bar.dataset.dayText; });
    $("#home-backup").addEventListener("click", downloadDataBackup); $("#restore-backup").addEventListener("click", chooseBackupFile);
    $("#home-view-orders").addEventListener("click", () => setView("ordenes"));
    $("#budget-add").addEventListener("click", () => notice("El formulario de presupuestos se incorpora en la siguiente etapa."));
    $("#new-client").addEventListener("click", () => openClientForm());
    $("#new-price").addEventListener("click", () => openPriceForm());
    $("#report-prev").addEventListener("click", () => { period.offset--; renderReports(); }); $("#report-next").addEventListener("click", () => { if (period.offset < 0) period.offset++; renderReports(); });
    $$("[data-period]").forEach((x) => x.addEventListener("click", () => {
      if (x.dataset.period === "rango" && period.mode !== "rango") { const range = currentRange(), day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; period.from = day(range.start); period.to = day(new Date(range.end - 1)); $("#report-from").value = period.from; $("#report-to").value = period.to; }
      period.mode = x.dataset.period; period.offset = 0; renderReports();
    }));
    ["#report-from", "#report-to"].forEach((id) => $(id).addEventListener("change", () => { const from = $("#report-from").value, to = $("#report-to").value; if (!from || !to) return; if (from > to) return notice("La fecha «desde» tiene que ser anterior a «hasta».", true); period.from = from; period.to = to; renderReports(); }));
    $("#report-group").addEventListener("change", renderReports); $("#report-pdf").addEventListener("click", exportClosingPdf); $("#report-excel").addEventListener("click", exportClosingExcel);
    $("#view-reportes").addEventListener("click", (event) => { const drill = event.target.closest("[data-drill]"); if (drill) openDrill(drill.dataset.drill); else if (event.target.closest("[data-report-costs]")) setView("costos"); });
    $("#fixed-costs-edit").addEventListener("click", openFixedCostsForm); $("#cash-add").addEventListener("click", openCashForm); $("#cash-branch").addEventListener("change", renderCash);
    $("#stock-add").addEventListener("click",()=>openStockForm());$("#stock-search").addEventListener("input",e=>renderStock(e.target.value));
    $("#sale-add").addEventListener("click",openSaleForm);$("#claim-add").addEventListener("click",()=>openClaimForm());
    const sidebar = $(".sidebar");
    const backdrop = $("#sidebar-backdrop");
    const toggleSidebar = (force) => {
      const open = typeof force === "boolean" ? force : !sidebar.classList.contains("open");
      sidebar.classList.toggle("open", open);
      backdrop.classList.toggle("visible", open);
      $("#menu-toggle").setAttribute("aria-expanded", String(open));
      $("#menu-toggle").setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
      $("#menu-toggle").textContent = open ? "×" : "☰";
    };
    $("#menu-toggle").addEventListener("click", () => toggleSidebar());
    $("#orders-new-order").addEventListener("click", () => openOrderForm());
    // El acceso «Más» ya no forma parte de la barra móvil.
    backdrop.addEventListener("click", () => toggleSidebar(false));
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") toggleSidebar(false); });
    $("#modal-form").addEventListener("submit", runAction); $("#cfg-save").addEventListener("click",saveE30Settings); $("#cfg-theme").addEventListener("change",saveTheme);
    $("#cfg-warranty-types").innerHTML = Rules.JOB_TYPES.map((x) => `<div class="field"><label for="cfg-warranty-${x.key}">${x.label}</label><input id="cfg-warranty-${x.key}" type="number" min="0" step="1" inputmode="numeric" placeholder="Igual que la general"></div>`).join("");
    ["ready", "delivery"].forEach((id) => { $(`#cfg-vars-${id}`).innerHTML = Rules.MESSAGE_VARIABLES.map((x) => `<button type="button" class="fault-chip" data-message-var="${x}" data-message-for="${id}">{${x}}</button>`).join(""); });
    let extrasTimer; $("#view-configuracion").addEventListener("input", (event) => { if (event.target.id === "cfg-theme") return; markSettingsDirty(); clearTimeout(extrasTimer); extrasTimer = setTimeout(renderSettingsExtras, 200); });
    $("#view-configuracion").addEventListener("click", (event) => {
      const button = event.target.closest("button"); if (!button) return;
      if (button.dataset.settingsTab) showSettingsSection(button.dataset.settingsTab);
      else if (button.dataset.messageVar) { const field = $(`#cfg-message-${button.dataset.messageFor}`); field.setRangeText(`{${button.dataset.messageVar}}`, field.selectionStart, field.selectionEnd, "end"); field.focus(); renderSettingsExtras(); markSettingsDirty(); }
      else if (button.dataset.messageReset) { const id = button.dataset.messageReset; $(`#cfg-message-${id}`).value = Rules.DEFAULT_MESSAGES[id === "ready" ? "listo" : "entrega"]; renderSettingsExtras(); markSettingsDirty(); }
      else if (button.id === "cfg-discard") { applySettingsToForm(); notice("Cambios descartados."); }
      else if (button.id === "cfg-fixed-edit") openFixedCostsForm();
    });
    $("#cfg-ticket-preview").addEventListener("load", (event) => { const page = event.target.contentDocument?.documentElement; if (page) event.target.style.height = `${page.scrollHeight + 28}px`; });
    window.addEventListener("beforeunload", (event) => { if (settingsDirty()) { event.preventDefault(); event.returnValue = ""; } });
    $("#modal").addEventListener("click", (event) => { if (event.target === $("#modal") || event.target.closest("[data-close]")) dismissModal(); });
    $("#modal").addEventListener("cancel", (event) => { if (event.target !== $("#modal")) return; event.preventDefault(); dismissModal(); });
    $("#modal").addEventListener("close", () => document.body.append($("#notice")));
    ["input", "change"].forEach((name) => $("#modal-form").addEventListener(name, () => { data.modalDirty = true; }));
    $("#modal-form").addEventListener("click", (event) => { if (event.target.closest("[data-fault],[data-pick-price],[data-pick-client],[data-remove-fixed]")) data.modalDirty = true; });
    document.addEventListener("keydown", (event) => {
      if($("#modal").open||event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey)return;
      const target=event.target;if(target&&(target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))return;
      if(event.key==="/"&&!event.shiftKey){event.preventDefault();openSearch();}
      else if(event.key==="F2"){event.preventDefault();$("#home-new-order").click();}
      else if(event.key==="F4"){event.preventDefault();const nav=document.querySelector('[data-view="precios"]');if(nav)nav.click();setTimeout(()=>$("#price-search")?.focus(),80);}
      else if(event.key==="F8"){event.preventDefault();const nav=document.querySelector('[data-view="clientes"]');if(nav)nav.click();setTimeout(()=>$("#client-search")?.focus(),80);}
      else if(event.key==="F9"){event.preventDefault();const nav=document.querySelector('[data-view="caja"]');if(nav)nav.click();setTimeout(()=>$("#cash-add")?.click(),80);}
      else if(event.key==="?"||(event.key==="/"&&event.shiftKey)){event.preventDefault();notice("Atajos: / buscar en todo · F2 nueva orden · F4 buscar precios · F8 buscar clientes · F9 movimiento de caja. No funcionan mientras escribís.");}
    });
    document.addEventListener("click", (event) => {
      const target = event.target.closest("[data-retry],[data-quick-state],[data-more-prices],[data-stock-move],[data-stock-edit],[data-claim-edit],[data-empty-add-price],[data-empty-bulk-price],[data-order],[data-client],[data-edit-client],[data-client-new-order],[data-edit-order],[data-open-order],[data-payment],[data-trash],[data-restore],[data-ticket],[data-edit-price],[data-toggle-price],[data-copy-price],[data-update-state],[data-costs],[data-add-photo],[data-sale-ticket], [data-whatsapp-order],[data-delivery-message],[data-ready-message],[data-add-part],[data-remove-part],[data-guild],[data-guild-pay],[data-remove-photo],[data-phone],[data-phone-sell],[data-phone-edit],[data-phone-remove],[data-phone-pay],[data-phone-undo],[data-phone-ticket],[data-phone-message],[data-phone-photo],[data-phone-photo-remove],[data-quote],[data-quote-phone],[data-quote-edit],[data-quote-sell],[data-quote-message],[data-quote-ticket],[data-quote-remove]");
      if (!target) return;
      if ("retry" in target.dataset) { data.failed.clear(); refresh(); }
      else if (target.dataset.quickState) openQuickStatePicker(target.dataset.quickState);
      else if (target.dataset.morePrices) { renderPrices.limit = (renderPrices.limit || 80) + 80; renderPrices($("#price-search").value); }
      else if ("emptyAddPrice" in target.dataset) openPriceForm();
      else if ("emptyBulkPrice" in target.dataset) openBulkPriceImport();
      else if (target.dataset.phone) openPhone(target.dataset.phone);
      else if (target.dataset.phoneSell) openPhoneSale(target.dataset.phoneSell);
      else if (target.dataset.phoneEdit) openPhoneForm(findPhone(target.dataset.phoneEdit));
      else if (target.dataset.quote) openQuote(target.dataset.quote);
      else if (target.dataset.quotePhone) openQuoteForm(null, findPhone(target.dataset.quotePhone));
      else if (target.dataset.quoteEdit) openQuoteForm(findQuote(target.dataset.quoteEdit));
      else if (target.dataset.quoteSell) sellQuote(target.dataset.quoteSell);
      else if (target.dataset.quoteMessage) openQuoteMessage(target.dataset.quoteMessage);
      else if (target.dataset.quoteTicket) printQuote(target.dataset.quoteTicket);
      else if (target.dataset.quoteRemove) removeQuote(target.dataset.quoteRemove);
      else if (target.dataset.phonePay) openPhonePayment(target.dataset.phonePay);
      else if (target.dataset.phoneTicket) printPhoneTicket(target.dataset.phoneTicket);
      else if (target.dataset.phoneMessage) openPhoneMessage(target.dataset.phoneMessage);
      else if (target.dataset.phonePhoto) addPhonePhoto(target.dataset.phonePhoto);
      else if (target.dataset.phonePhotoRemove) removePhonePhoto(target.dataset.phonePhotoRemove, target.dataset.phoneId);
      else if (target.dataset.phoneRemove) phoneChange(target.dataset.phoneRemove, "e30_equipo_quitar", "¿Quitar este iPhone de la lista? Si anotaste la compra en Caja, también se borra esa salida.", "iPhone quitado.");
      else if (target.dataset.phoneUndo) phoneChange(target.dataset.phoneUndo, "e30_equipo_anular_venta", "¿Anular esta venta? El iPhone vuelve a estar disponible y se borran sus cobros de Caja. Si tomaste un equipo en parte de pago, sale de la lista.", "Venta anulada.");
      else if (target.dataset.order) openOrder(target.dataset.order);
      else if (target.dataset.client) openClient(target.dataset.client);
      else if (target.dataset.editClient) openClientForm(data.clients.find((row) => String(row.id) === target.dataset.editClient));
      else if (target.dataset.clientNewOrder) { const client = data.clients.find((row) => row.id === target.dataset.clientNewOrder); closeModal(); openOrderForm({ cliente_id: client?.id }); }
      else if (target.dataset.editOrder) openOrderForm(data.currentOrder || data.orders.find((row) => String(row.id) === target.dataset.editOrder));
      else if (target.dataset.openOrder) openOrder(target.dataset.openOrder);
      else if (target.dataset.payment) openPayment(target.dataset.payment, Number(target.dataset.balance));
      else if (target.dataset.trash) trashOrder(target.dataset.trash);
      else if (target.dataset.restore) restoreOrder(target.dataset.restore);
      else if (target.dataset.addPart) { const order = data.orders.find((x) => String(x.id) === target.dataset.addPart) || data.currentOrder; if (order) openPartForm(order); }
      else if (target.dataset.removePart) removePart(target.dataset.removePart);
      else if (target.dataset.readyMessage) openReadyMessage(target.dataset.readyMessage);
      else if (target.dataset.deliveryMessage) openDeliveryMessage(target.dataset.deliveryMessage);
      else if (target.dataset.whatsappOrder) {
        const order = data.currentOrder && String(data.currentOrder.id) === target.dataset.whatsappOrder ? data.currentOrder : data.orders.find((row) => String(row.id) === target.dataset.whatsappOrder);
        const phone = whatsappPhone(order);
        if (!phone) return notice("Esta orden no tiene un teléfono de contacto cargado.", true);
        const customer = order.clientes?.nombre || order.cliente || "Hola";
        const message = `Hola ${customer}, te escribimos por tu reparación.\nOrden #${order.id} · ${order.modelo || "Equipo"}\nEstado: ${order.estado || "En revisión"}.`;
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener");
      }
      else if (target.dataset.ticket) openTicketOutputPicker(target.dataset.ticket, target.dataset.ticketType || "recepcion");
      else if (target.dataset.saleTicket) printSaleTicket(target.dataset.saleTicket);
      else if (target.dataset.updateState) updateOrderState(target.dataset.updateState);
      else if (target.dataset.costs) { const order=data.orders.find(x=>String(x.id)===target.dataset.costs)||data.currentOrder; if(order)openCostsForm(order); }
      else if (target.dataset.addPhoto) addOrderPhoto(target.dataset.addPhoto, target.dataset.moment);
      else if (target.dataset.removePhoto) removeOrderPhoto(target.dataset.removePhoto);
      else if (target.dataset.guildPay) openGuildPayment(target.dataset.guildPay);
      else if (target.dataset.guild) openGuild(target.dataset.guild);
      else if (target.dataset.editPrice) openPriceForm(data.prices.find((row) => String(row.id) === target.dataset.editPrice));
      else if (target.dataset.copyPrice) { const price=data.prices.find((row)=>String(row.id)===target.dataset.copyPrice); if(price){const value=`${price.marca||""} ${price.modelo} · ${price.servicio}: ${money(getPriceArs(price)) + " (" + formatUSD(getPriceUsd(price)) + ")"}`.trim(); if(navigator.clipboard?.writeText){navigator.clipboard.writeText(value).then(()=>notice("Precio copiado."),()=>notice("No se pudo copiar el precio.",true));}else{notice("Tu navegador no permite copiar desde esta página.",true);}} }
      else if (target.dataset.togglePrice) togglePrice(target.dataset.togglePrice, target.dataset.active === "true");
      else if(target.dataset.stockMove)openStockMove(target.dataset.stockMove);
      else if(target.dataset.stockEdit)openStockForm(data.stockItems.find(x=>String(x.id)===target.dataset.stockEdit));
      else if(target.dataset.claimEdit)openClaimForm(data.claims.find(x=>String(x.id)===target.dataset.claimEdit));
    });
    const queryOrders = () => { clearTimeout(data.queryTimer); data.queryTimer = setTimeout(async () => { try { await showOrders(); } catch (error) { notice(error.message, true); } }, 250); };
    $("#order-search").addEventListener("input", queryOrders); $("#branch-filter").addEventListener("change", () => renderOrders());
    $("#state-filter").addEventListener("change", () => renderOrders());
    $("#client-search").addEventListener("input", (event) => renderClients(event.target.value)); $("#global-open").addEventListener("click", openSearch);
    $$("[data-client-tab]").forEach((x) => x.addEventListener("click", () => { renderClients.tab = x.dataset.clientTab; $("#client-search").value = ""; renderClients(); }));
    $("#price-search").addEventListener("focus", () => document.body.classList.add("price-searching"));
    $("#price-search").addEventListener("blur", () => document.body.classList.remove("price-searching"));
    $("#price-search").addEventListener("input", (event) => { renderPrices.limit = 80; renderPrices(event.target.value); }); $$("#view-precios .filter-chip").forEach((chip) => chip.addEventListener("click", () => { $$("#view-precios .filter-chip").forEach(x => x.classList.toggle("active", x === chip)); renderPrices.limit = 80; renderPrices($("#price-search").value); }));
    document.addEventListener("click", (event) => { const row = event.target.closest(".price-row"); if (row && !event.target.closest("button")) row.classList.toggle("open"); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && $("#app").hidden === false) { loadBlueQuote(); if (Date.now() - (refresh.last || 0) > 20000) refresh(); } });
  }
  function initialize() {
    $("#state-filter").insertAdjacentHTML("beforeend", Rules.ORDER_STATES.map((state) => `<option>${esc(state)}</option>`).join(""));
    bindEvents(); 
    data.settings=getE30Settings();applySettingsToForm();applyTheme();$("#cfg-rate-source").addEventListener("change",()=>{$("#cfg-manual-rate-wrap").hidden=$("#cfg-rate-source").value!=="manual";});
    sb.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return; // getSession() below owns the first load; avoid duplicate initial refresh.
      if (session) { showApp(session); setTimeout(() => { loadCloudSettings(); refresh(); loadBlueQuote(); startRemotePrintReceiver(); }, 0); } else showLogin();
    });
    sb.auth.getSession().then(({ data: sessionData, error }) => {
      if (error) return showLogin(error.message);
      if (!sessionData.session) return showLogin();
      showApp(sessionData.session); loadCloudSettings(); refresh(); loadBlueQuote(); startRemotePrintReceiver();
    }).catch((error) => showLogin(error.message));
  }
  initialize();
})();
