"use strict";

const API = "https://api.deadlock-api.com";

const TIPOS = {
  assassin: {
    nombre: "Asesino",
    consejo: "Suele ser frágil si lo atrapas: juega cerca de tu equipo y guarda tu control o tu escape para cuando se lance sobre ti."
  },
  brawler: {
    nombre: "Brawler",
    consejo: "Aguanta mucho daño en el cuerpo a cuerpo: evita pelear a corta distancia sin ventaja y castígalo a distancia con daño sostenido."
  },
  marksman: {
    nombre: "Tirador",
    consejo: "Su fuerza es el daño a distancia: usa coberturas, flanquéalo y aprovecha los momentos en que recarga o tiene que reposicionarse."
  },
  mystic: {
    nombre: "Místico",
    consejo: "Depende de sus habilidades: presiónalo cuando las tenga en enfriamiento y no te quedes agrupado dentro de su zona de daño."
  },
  healer: {
    nombre: "Sanador",
    consejo: "Sostiene a su equipo: si puedes, enfócalo primero o presiona antes de que sus curaciones y escudos estén listos."
  }
};

const METRICAS = [
  ["Kills", "kills", "enemy_kills", true, 2],
  ["Muertes", "deaths", "enemy_deaths", false, 2],
  ["Asistencias", "assists", "enemy_assists", true, 2],
  ["Last hits", "last_hits", "enemy_last_hits", true, 1],
  ["Denies", "denies", "enemy_denies", true, 1],
  ["Creeps", "creeps", "enemy_creeps", true, 1],
  ["Net worth (souls)", "networth", "enemy_networth", true, 0],
  ["Daño a objetivos", "obj_damage", "enemy_obj_damage", true, 0]
];

const PARES = [
  ["hero_id", "enemy_hero_id"],
  ["kills", "enemy_kills"],
  ["deaths", "enemy_deaths"],
  ["assists", "enemy_assists"],
  ["denies", "enemy_denies"],
  ["last_hits", "enemy_last_hits"],
  ["networth", "enemy_networth"],
  ["obj_damage", "enemy_obj_damage"],
  ["creeps", "enemy_creeps"]
];

const SLOTS = {
  weapon: { nombre: "Arma", clase: "text-bg-warning" },
  spirit: { nombre: "Espíritu", clase: "text-bg-info" },
  vitality: { nombre: "Vitalidad", clase: "text-bg-success" }
};

const state = {
  heroes: [],
  heroMap: new Map(),
  itemMap: new Map(),
  itemsPromise: null,
  itemsData: null,
  slot: "all",
  actual: null,
  appIniciada: false,
  iniciando: false,
  cache: new Map(),
  pairs: new Map(),
  token: 0
};

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function fmt(x, d = 1) {
  if (!Number.isFinite(x)) return "–";
  return x.toLocaleString("es-MX", { minimumFractionDigits: d, maximumFractionDigits: d });
}

const fmtInt = (x) => fmt(x, 0);
const pct = (x, d = 1) => fmt(x * 100, d) + "%";

function wilson(wins, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = wins / n;
  const den = 1 + (z * z) / n;
  const centro = (p + (z * z) / (2 * n)) / den;
  const mitad = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, centro - mitad), Math.min(1, centro + mitad)];
}

function heroName(id) {
  return state.heroMap.get(id)?.name ?? `Héroe #${id}`;
}

function heroImg(h, grande = false) {
  const im = h?.images || {};
  const src = im.icon_hero_card_webp || im.icon_hero_card || im.icon_image_small_webp || im.icon_image_small || "";
  if (!src) return `<span class="hero-icon ${grande ? "hero-icon-lg" : ""}"></span>`;
  return `<img class="hero-icon ${grande ? "hero-icon-lg" : ""}" src="${esc(src)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
}

function alerta(tipo, html) {
  return `<div class="alert alert-${tipo} mb-0" role="alert">${html}</div>`;
}

function cargando(texto) {
  return `<div class="text-center text-body-secondary py-5">
    <div class="spinner-border" role="status"><span class="visually-hidden">Cargando…</span></div>
    <p class="mt-3 mb-0">${esc(texto)}</p></div>`;
}

const CREDENCIALES = { usuario: "Usuario", clave: "1234" };
const CLAVE_SESION = "dl_sesion";

function leerSesion() {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLAVE_SESION));
    return s && (s.rol === "usuario" || s.rol === "visitante") ? s : null;
  } catch (e) {
    return null;
  }
}

function guardarSesion(s) {
  try { sessionStorage.setItem(CLAVE_SESION, JSON.stringify(s)); } catch (e) {}
}

const esUsuario = () => leerSesion()?.rol === "usuario";

function mostrarPantalla() {
  const s = leerSesion();
  $("pantallaLogin").classList.toggle("d-none", !!s);
  $("app").classList.toggle("d-none", !s);
  $("infoSesion").classList.toggle("d-none", !s);

  if (s) {
    const usuario = s.rol === "usuario";
    $("sesionRol").textContent = usuario ? "Usuario" : "Visitante";
    $("sesionRol").className = "badge " + (usuario ? "text-bg-success" : "text-bg-secondary");
    $("btnSalir").textContent = usuario ? "Cerrar sesión" : "Iniciar sesión";
  } else {
    $("loginClave").value = "";
    $("loginError").classList.add("d-none");
  }
}

function entrar(rol) {
  guardarSesion({ rol });
  $("loginClave").value = "";
  mostrarPantalla();
  iniciarApp();
}

function cerrarSesion() {
  try { sessionStorage.removeItem(CLAVE_SESION); } catch (e) {}
  state.token++;
  mostrarPantalla();
}

function conectarSesion() {
  $("formLogin").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const u = $("loginUsuario").value.trim();
    const c = $("loginClave").value;
    if (u.toLowerCase() === CREDENCIALES.usuario.toLowerCase() && c === CREDENCIALES.clave) {
      entrar("usuario");
    } else {
      const err = $("loginError");
      err.textContent = "Usuario o contraseña incorrectos.";
      err.classList.remove("d-none");
    }
  });
  $("btnVisitante").addEventListener("click", () => entrar("visitante"));
  $("btnSalir").addEventListener("click", cerrarSesion);
}

const CLAVE_CORR = "dl_correcciones";
const TIPOS_CORR = ["Consejo", "Dato estadístico", "Ítem", "Otro"];
const MAX_CORR = 500;

function leerCorrecciones() {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE_CORR));
    return d && typeof d === "object" && !Array.isArray(d) ? d : {};
  } catch (e) {
    return {};
  }
}

function escribirCorrecciones(obj) {
  try {
    localStorage.setItem(CLAVE_CORR, JSON.stringify(obj));
    return true;
  } catch (e) {
    return false;
  }
}

function fechaCorta(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" });
}

function renderCorrecciones(aviso = "") {
  const cont = $("correccionesCont");
  if (!cont || !state.actual) return;

  const { a, b } = state.actual;
  const nA = heroName(a), nB = heroName(b);
  const usuario = esUsuario();
  const lista = (leerCorrecciones()[`${a}-${b}`] || []).slice().reverse();

  const formulario = usuario
    ? `<div class="card-body border-bottom">
        <div class="row g-2">
          <div class="col-md-3">
            <label class="form-label small" for="corrTipo">Tipo</label>
            <select id="corrTipo" class="form-select form-select-sm">
              ${TIPOS_CORR.map((t) => `<option>${esc(t)}</option>`).join("")}
            </select>
          </div>
          <div class="col-md-9">
            <label class="form-label small" for="corrTexto">Tu corrección</label>
            <textarea id="corrTexto" class="form-control" rows="2" maxlength="${MAX_CORR}"
              placeholder="Ej.: contra ${esc(nB)} conviene jugar a distancia porque…"></textarea>
          </div>
        </div>
        <div class="d-flex justify-content-end mt-2">
          <button type="button" class="btn btn-sm btn-deadlock" data-accion="guardar-correccion">Guardar corrección</button>
        </div>
      </div>`
    : `<div class="card-body border-bottom small text-body-secondary d-flex flex-wrap justify-content-between align-items-center gap-2">
        <span>Estás como <strong>Visitante</strong>: puedes leer las correcciones, pero solo el Usuario puede dejarlas.</span>
        <button type="button" class="btn btn-sm btn-outline-deadlock" data-accion="ir-login">Iniciar sesión</button>
      </div>`;

  const items = lista.length
    ? lista.map((c) => `<li class="list-group-item d-flex justify-content-between gap-3">
        <div class="flex-grow-1">
          <span class="badge text-bg-secondary">${esc(c.tipo)}</span>
          <span class="small text-body-secondary ms-1">${esc(fechaCorta(c.fecha))} · ${esc(c.autor)}</span>
          <div class="mt-1 corr-texto">${esc(c.texto)}</div>
        </div>
        ${usuario ? `<div><button type="button" class="btn btn-sm btn-outline-danger" data-borrar="${esc(c.id)}">Eliminar</button></div>` : ""}
      </li>`).join("")
    : `<li class="list-group-item text-body-secondary small">Aún no hay correcciones para este matchup.</li>`;

  cont.innerHTML = `<div class="card">
      <div class="card-header d-flex justify-content-between align-items-center">
        <span class="fw-semibold">Correcciones de ${esc(nA)} vs ${esc(nB)}</span>
        <span class="badge text-bg-secondary">${lista.length}</span>
      </div>
      ${aviso ? `<div class="card-body pb-0">${alerta("warning", esc(aviso))}</div>` : ""}
      ${formulario}
      <ul class="list-group list-group-flush">${items}</ul>
    </div>`;
}

function guardarCorreccion() {
  if (!esUsuario()) return renderCorrecciones("Solo el Usuario puede dejar correcciones.");
  if (!state.actual) return;

  const texto = ($("corrTexto")?.value || "").trim();
  if (!texto) return renderCorrecciones("Escribe la corrección antes de guardarla.");

  const tipoElegido = $("corrTipo")?.value;
  const tipo = TIPOS_CORR.includes(tipoElegido) ? tipoElegido : "Otro";
  const clave = `${state.actual.a}-${state.actual.b}`;
  const todas = leerCorrecciones();
  if (!Array.isArray(todas[clave])) todas[clave] = [];

  todas[clave].push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    tipo,
    texto: texto.slice(0, MAX_CORR),
    fecha: new Date().toISOString(),
    autor: "Usuario"
  });

  if (!escribirCorrecciones(todas)) {
    return renderCorrecciones("No se pudo guardar: el navegador bloqueó el almacenamiento.");
  }
  renderCorrecciones();
}

function borrarCorreccion(id) {
  if (!esUsuario()) return renderCorrecciones("Solo el Usuario puede eliminar correcciones.");
  if (!state.actual) return;

  const clave = `${state.actual.a}-${state.actual.b}`;
  const todas = leerCorrecciones();
  todas[clave] = (todas[clave] || []).filter((c) => c.id !== id);
  if (!todas[clave].length) delete todas[clave];
  escribirCorrecciones(todas);
  renderCorrecciones();
}

async function fetchJson(path, params = {}) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") url.searchParams.set(k, v);
  }

  let res;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new Error("No se pudo conectar con la API. Revisa tu internet; si abriste el archivo con doble clic, prueba servirlo con un servidor local (por ejemplo, la extensión Live Server).");
  }

  if (!res.ok) {
    let msg = `La API respondió con el código ${res.status}.`;
    if ([429, 503, 504].includes(res.status)) {
      const espera = res.headers.get("Retry-After");
      msg += espera ? ` Espera ${espera} s antes de reintentar.` : " Intenta de nuevo en un momento.";
    }
    if (res.status === 504) msg += " Prueba con una ventana de tiempo más corta.";
    throw new Error(msg);
  }
  return res.json();
}

async function cargarHeroes() {
  const data = await fetchJson("/v1/assets/heroes");
  const todos = Array.isArray(data) ? data : [];
  todos.forEach((h) => state.heroMap.set(h.id, h));

  const jugables = todos.filter((h) => h.player_selectable && !h.disabled);
  state.heroes = (jugables.length ? jugables : todos)
    .slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

  if (!state.heroes.length) throw new Error("La API no devolvió héroes.");
}

async function cargarRangos() {
  const sel = $("selRango");
  sel.innerHTML = `<option value="">Todos los rangos</option>`;
  try {
    const data = await fetchJson("/v1/assets/ranks");
    const ranks = (Array.isArray(data) ? data : [])
      .filter((r) => r.tier >= 1)
      .sort((a, b) => a.tier - b.tier);
    ranks.forEach((r) => {
      sel.insertAdjacentHTML("beforeend", `<option value="${r.tier * 10 + 1}">${esc(r.name)} o superior</option>`);
    });
  } catch (e) {
    for (let t = 1; t <= 11; t++) {
      sel.insertAdjacentHTML("beforeend", `<option value="${t * 10 + 1}">Tier ${t} o superior</option>`);
    }
  }
}

async function consultar(path, params) {
  const clave = path + JSON.stringify(params);
  if (!state.cache.has(clave)) {
    const data = await fetchJson(path, params);
    state.cache.set(clave, Array.isArray(data) ? data : []);
  }
  return state.cache.get(clave);
}

function filtrosBase() {
  const dias = Number($("selDias").value);
  const ahora = Math.floor(Date.now() / 3600000) * 3600;
  return {
    min_unix_timestamp: ahora - dias * 86400,
    min_average_badge: $("selRango").value || null
  };
}

function obtenerFilas() {
  return consultar("/v1/analytics/hero-counter-stats", {
    ...filtrosBase(),
    same_lane_filter: $("chkLane").checked,
    min_matches: $("selMin").value
  });
}

function asegurarItems() {
  if (!state.itemsPromise) {
    state.itemsPromise = fetchJson("/v1/assets/items")
      .then((data) => {
        (Array.isArray(data) ? data : [])
          .filter((it) => it.type === "upgrade" && !it.disabled)
          .forEach((it) => state.itemMap.set(it.id, it));
      })
      .catch(() => {});
  }
  return state.itemsPromise;
}

function calcularItems(vs, base) {
  const baseMap = new Map(base.map((r) => [r.item_id, r]));
  const out = [];
  for (const r of vs) {
    const meta = state.itemMap.get(r.item_id);
    const b = baseMap.get(r.item_id);
    if (!meta || !b || !r.matches || !b.matches) continue;

    const p1 = r.wins / r.matches;
    const p0 = b.wins / b.matches;
    const delta = p1 - p0;
    const se = Math.sqrt((p1 * (1 - p1)) / r.matches + (p0 * (1 - p0)) / b.matches);
    out.push({
      id: r.item_id, meta, n: r.matches, p1, p0, delta,
      lo: delta - 1.96 * se,
      tiempo: r.avg_buy_time_s
    });
  }
  return out.sort((x, y) => y.lo - x.lo);
}

function fmtTiempo(s) {
  if (!Number.isFinite(s)) return "–";
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

function itemImg(meta) {
  const src = meta?.shop_image_small_webp || meta?.shop_image_small || meta?.image_webp || meta?.image || "";
  if (!src) return `<span class="hero-icon"></span>`;
  return `<img class="hero-icon" src="${esc(src)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
}

async function cargarItems(a, b, token) {
  const cont = $("itemsCont");
  if (!cont) return;
  cont.innerHTML = cargando("Buscando ítems efectivos…");

  try {
    const comunes = {
      ...filtrosBase(),
      bucket: "no_bucket",
      hero_ids: $("chkItemsHero").checked ? a : null
    };
    const [, vs, base] = await Promise.all([
      asegurarItems(),
      consultar("/v1/analytics/item-stats", {
        ...comunes,
        enemy_hero_ids: b,
        same_lane_filter: $("chkLane").checked,
        min_matches: $("selMin").value
      }),
      consultar("/v1/analytics/item-stats", { ...comunes, min_matches: 20 })
    ]);
    if (token !== state.token) return;
    state.itemsData = { a, b, items: calcularItems(vs, base) };
    renderItems();
  } catch (e) {
    if (token !== state.token) return;
    state.itemsData = null;
    cont.innerHTML = alerta("warning", `No se pudieron cargar los ítems: ${esc(e.message)}`);
  }
}

function renderItems() {
  const cont = $("itemsCont");
  const d = state.itemsData;
  if (!cont || !d) return;

  const nB = heroName(d.b);
  const soloHeroe = $("chkItemsHero").checked;

  const lista = d.items
    .filter((x) => x.delta > 0 && (state.slot === "all" || x.meta.item_slot_type === state.slot))
    .slice(0, 12);

  const botones = [["all", "Todos"], ...Object.entries(SLOTS).map(([k, s]) => [k, s.nombre])]
    .map(([k, nombre]) => `<button type="button" class="btn btn-sm ${state.slot === k ? "btn-deadlock" : "btn-outline-secondary"}" data-slot="${k}">${esc(nombre)}</button>`)
    .join("");

  const filas = lista.map((x) => {
    const slot = SLOTS[x.meta.item_slot_type];
    const fuerte = x.lo > 0;
    return `<tr>
      <td>
        <div class="d-flex align-items-center gap-2">
          ${itemImg(x.meta)}
          <div>
            <div class="fw-semibold">${esc(x.meta.name)}</div>
            <div class="small">
              ${slot ? `<span class="badge ${slot.clase}">${esc(slot.nombre)}</span>` : ""}
              ${x.meta.item_tier ? `<span class="badge text-bg-secondary">T${x.meta.item_tier}</span>` : ""}
              ${x.meta.cost ? `<span class="text-body-secondary">${fmtInt(x.meta.cost)} souls</span>` : ""}
            </div>
          </div>
        </div>
      </td>
      <td class="text-end">${pct(x.p1)}</td>
      <td class="text-end text-body-secondary">${pct(x.p0)}</td>
      <td class="text-end fw-bold text-success">+${fmt(x.delta * 100, 1)} pp</td>
      <td class="text-end">${fmtInt(x.n)}</td>
      <td class="text-end">${fmtTiempo(x.tiempo)}</td>
      <td><span class="badge ${fuerte ? "text-bg-success" : "text-bg-secondary"}">${fuerte ? "Señal clara" : "Posible"}</span></td>
    </tr>`;
  }).join("");

  const cuerpo = lista.length
    ? `<div class="table-responsive">
        <table class="table table-sm align-middle mb-0">
          <thead>
            <tr class="small text-body-secondary">
              <th>Ítem</th>
              <th class="text-end">WR vs ${esc(nB)}</th>
              <th class="text-end">WR normal</th>
              <th class="text-end">Diferencia (pp)</th>
              <th class="text-end">Partidas</th>
              <th class="text-end">Compra prom.</th>
              <th></th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`
    : `<div class="card-body text-body-secondary small">No hay ítems con ventaja de este tipo con los filtros actuales. Prueba otro tipo, más días, menos partidas mínimas${soloHeroe ? " o desactiva \"Ítems solo con mi héroe\"" : ""}.</div>`;

  cont.innerHTML = `<div class="card">
      <div class="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div class="fw-semibold">Ítems recomendados contra ${esc(nB)}</div>
        <div class="btn-group" role="group" aria-label="Tipo de ítem">${botones}</div>
      </div>
      ${cuerpo}
    </div>`;
}

function indexar(filas) {
  state.pairs = new Map(filas.map((r) => [`${r.hero_id}-${r.enemy_hero_id}`, r]));
}

function invertir(r) {
  const o = { matches_played: r.matches_played, wins: r.matches_played - r.wins };
  for (const [a, b] of PARES) {
    o[a] = r[b];
    o[b] = r[a];
  }
  return o;
}

function getPair(h, e) {
  const directa = state.pairs.get(`${h}-${e}`);
  if (directa) return directa;
  const espejo = state.pairs.get(`${e}-${h}`);
  return espejo ? invertir(espejo) : null;
}

function ranking(heroId, modo) {
  const out = [];
  for (const h of state.heroes) {
    if (h.id === heroId) continue;
    const p = modo === "vs" ? getPair(h.id, heroId) : getPair(heroId, h.id);
    if (!p || !p.matches_played) continue;
    const [lo, hi] = wilson(p.wins, p.matches_played);
    out.push({ id: h.id, wins: p.wins, n: p.matches_played, wr: p.wins / p.matches_played, lo, hi });
  }
  return out;
}

function previewHeroe(id) {
  const h = state.heroMap.get(id);
  if (!h) return "";
  const tipo = TIPOS[h.hero_type];
  const rol = h.description?.role || "";
  return `${heroImg(h, true)}
    <div>
      <div class="fw-bold fs-5">${esc(h.name)}</div>
      ${tipo ? `<span class="badge text-bg-secondary">${esc(tipo.nombre)}</span>` : ""}
      ${rol ? `<div class="small text-body-secondary mt-1">${esc(rol)}</div>` : ""}
    </div>`;
}

function veredicto(wins, n) {
  const [lo, hi] = wilson(wins, n);
  if (lo > 0.5) return { clase: "success", titulo: "Matchup favorable" };
  if (hi < 0.5) return { clase: "danger", titulo: "Matchup desfavorable" };
  return { clase: "warning", titulo: "Matchup parejo" };
}

function consejos(S, nA, nB, hB) {
  const n = S.matches_played;
  const out = [];
  const ratio = (x, y) => (y > 0 ? x / y : 1);
  const [lo, hi] = wilson(S.wins, n);

  if (lo > 0.5) {
    out.push(["success", `<strong>${esc(nA)} tiene ventaja contra ${esc(nB)}</strong>: gana ${pct(S.wins / n)} de ${fmtInt(n)} partidas. Juega tu plan normal y aprovecha la ventaja con presión temprana.`]);
  } else if (hi < 0.5) {
    out.push(["danger", `<strong>${esc(nA)} lo tiene difícil contra ${esc(nB)}</strong>: solo gana ${pct(S.wins / n)} de ${fmtInt(n)} partidas. Considera elegir uno de los counters recomendados de abajo, o juega más seguro y apóyate en tu equipo.`]);
  } else {
    out.push(["warning", `<strong>Matchup parejo</strong> (${pct(S.wins / n)} en ${fmtInt(n)} partidas): no hay una ventaja clara en los datos, así que decide la ejecución, el farm y los objetivos.`]);
  }

  const nw = ratio(S.networth, S.enemy_networth) - 1;
  if (nw > 0.03) {
    out.push(["success", `${esc(nA)} termina con ~${pct(nw, 0)} más souls que ${esc(nB)}: en este duelo el farm y las rotaciones suelen salirte bien. No lo descuides.`]);
  } else if (nw < -0.03) {
    out.push(["danger", `${esc(nB)} termina con ~${pct(-nw, 0)} más souls: evita regalarle farm y muertes, y usa denies y orbes para frenar su ventaja económica.`]);
  }

  const dA = S.deaths / n, dB = S.enemy_deaths / n;
  const kA = S.kills / n, kB = S.enemy_kills / n;
  if (dA > dB * 1.1) {
    out.push(["danger", `Mueres más que ${esc(nB)} (${fmt(dA, 2)} vs ${fmt(dB, 2)} por partida): evita los duelos aislados, juega cerca de tu equipo y reserva tu escape.`]);
  } else if (dA < dB * 0.9) {
    out.push(["success", `Mueres menos que ${esc(nB)} (${fmt(dA, 2)} vs ${fmt(dB, 2)} por partida): puedes intercambiar daño con más confianza.`]);
  } else if (kA > kB * 1.1) {
    out.push(["success", `Consigues más kills que ${esc(nB)} (${fmt(kA, 2)} vs ${fmt(kB, 2)}): busca peleas activas en vez de esperar.`]);
  }

  const oA = S.obj_damage / n, oB = S.enemy_obj_damage / n;
  if (oA > oB * 1.1) {
    out.push(["info", `Haces más daño a objetivos que ${esc(nB)}: cuando él esté lejos, muerto o en otra línea, aprovecha para empujar torres.`]);
  } else if (oA < oB * 0.9) {
    out.push(["info", `${esc(nB)} hace más daño a objetivos: no lo dejes empujar solo; defiende o rota a tiempo.`]);
  }

  const lhA = S.last_hits / n, lhB = S.enemy_last_hits / n;
  if (lhA < lhB * 0.9) {
    out.push(["warning", `${esc(nB)} te gana en last hits (${fmt(lhA, 1)} vs ${fmt(lhB, 1)}): en línea juega más seguro y usa los denies para igualar.`]);
  }

  const tipo = TIPOS[hB?.hero_type];
  if (tipo) {
    out.push(["info", `<strong>Consejo general contra un ${esc(tipo.nombre.toLowerCase())}:</strong> ${esc(tipo.consejo)}`]);
  }

  return out;
}

function itemHeroe(it, destino, titulo) {
  const h = state.heroMap.get(it.id);
  const clase = it.wr >= 0.53 ? "success" : it.wr <= 0.47 ? "danger" : "secondary";
  return `<button type="button" class="list-group-item list-group-item-action d-flex align-items-center gap-2"
            data-destino="${destino}" data-hero="${it.id}" title="${esc(titulo)}">
      ${heroImg(h)}
      <span class="flex-grow-1 text-start">${esc(heroName(it.id))}</span>
      <span class="badge text-bg-${clase}">${pct(it.wr)}</span>
      <small class="text-body-secondary">${fmtInt(it.n)} p.</small>
    </button>`;
}

function tarjetaLista(titulo, items, destino, tituloBtn) {
  const cuerpo = items.length
    ? `<div class="list-group list-group-flush">${items.map((it) => itemHeroe(it, destino, tituloBtn)).join("")}</div>`
    : `<div class="card-body text-body-secondary small">Sin datos suficientes con estos filtros.</div>`;
  return `<div class="card h-100">
      <div class="card-header fw-semibold">${esc(titulo)}</div>
      ${cuerpo}
    </div>`;
}

function renderResultado(a, b, token) {
  const cont = $("resultado");
  const nA = heroName(a), nB = heroName(b);
  const S = getPair(a, b);

  if (!S || !S.matches_played) {
    cont.innerHTML = alerta("info", `No hay datos suficientes de <strong>${esc(nA)}</strong> contra <strong>${esc(nB)}</strong> con estos filtros.
      Prueba con una ventana de tiempo mayor, menos partidas mínimas o desactivando "Solo misma línea".`)
      + `<div class="mt-4" id="itemsCont"></div>`;
    cargarItems(a, b, token);
    return;
  }

  const n = S.matches_played;
  const wr = S.wins / n;
  const [lo, hi] = wilson(S.wins, n);
  const v = veredicto(S.wins, n);
  const hB = state.heroMap.get(b);
  state.actual = { a, b };

  const filas = METRICAS.map(([nombre, k, ek, masEsMejor, dec]) => {
    const va = S[k] / n, vb = S[ek] / n;
    const total = va + vb;
    const pa = total > 0 ? (va / total) * 100 : 50;
    const gana = va === vb ? null : ((va > vb) === masEsMejor ? "a" : "b");
    return `<tr>
      <th scope="row" class="fw-normal">${esc(nombre)}</th>
      <td class="text-end ${gana === "a" ? "fw-bold text-success" : ""}">${fmt(va, dec)}</td>
      <td class="metric-bar">
        <div class="progress-stacked" style="height:8px">
          <div class="progress" style="width:${pa.toFixed(1)}%"><div class="progress-bar"></div></div>
          <div class="progress" style="width:${(100 - pa).toFixed(1)}%"><div class="progress-bar bg-secondary"></div></div>
        </div>
      </td>
      <td class="${gana === "b" ? "fw-bold text-danger" : ""}">${fmt(vb, dec)}</td>
    </tr>`;
  }).join("");

  const kdaA = (S.kills + S.assists) / Math.max(S.deaths, 1);
  const kdaB = (S.enemy_kills + S.enemy_assists) / Math.max(S.enemy_deaths, 1);

  const tips = consejos(S, nA, nB, hB)
    .map(([clase, html]) => `<li class="list-group-item tip-item tip-${clase}">${html}</li>`)
    .join("");

  const contraB = ranking(b, "vs").sort((x, y) => y.lo - x.lo).slice(0, 8);
  const sufreA = ranking(a, "contra").sort((x, y) => x.hi - y.hi).slice(0, 5);
  const domA = ranking(a, "contra").sort((x, y) => y.lo - x.lo).slice(0, 5);

  const aviso = n < 100
    ? `<div class="small text-warning mt-2">Muestra pequeña (${fmtInt(n)} partidas): toma el resultado con cautela.</div>`
    : "";

  cont.innerHTML = `
    <div class="row g-4">

      <div class="col-lg-5">
        <div class="card h-100 border-${v.clase}">
          <div class="card-body text-center">
            <div class="text-body-secondary small mb-1">${esc(nA)} contra ${esc(nB)}</div>
            <div class="big-percent text-${v.clase}">${pct(wr)}</div>
            <div class="fw-semibold mt-1">${esc(v.titulo)}</div>
            <div class="progress mt-3" style="height:12px" role="progressbar" aria-valuenow="${(wr * 100).toFixed(1)}" aria-valuemin="0" aria-valuemax="100">
              <div class="progress-bar bg-${v.clase}" style="width:${(wr * 100).toFixed(1)}%"></div>
            </div>
            <div class="small text-body-secondary mt-2">
              ${fmtInt(S.wins)} victorias de ${fmtInt(n)} partidas<br>
              Intervalo de confianza 95%: ${pct(lo)} – ${pct(hi)}
            </div>
            ${aviso}
          </div>
        </div>
      </div>

      <div class="col-lg-7">
        <div class="card h-100">
          <div class="card-header fw-semibold">Promedio por partida</div>
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
              <thead>
                <tr class="small text-body-secondary">
                  <th></th>
                  <th class="text-end">${esc(nA)}</th>
                  <th></th>
                  <th>${esc(nB)}</th>
                </tr>
              </thead>
              <tbody>
                ${filas}
                <tr>
                  <th scope="row" class="fw-normal">KDA ((K+A)/D)</th>
                  <td class="text-end ${kdaA > kdaB ? "fw-bold text-success" : ""}">${fmt(kdaA, 2)}</td>
                  <td></td>
                  <td class="${kdaB > kdaA ? "fw-bold text-danger" : ""}">${fmt(kdaB, 2)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="col-12">
        <div class="card">
          <div class="card-header fw-semibold">Cómo jugarle a ${esc(nB)} con ${esc(nA)}</div>
          <ul class="list-group list-group-flush">${tips}</ul>
        </div>
      </div>

      <div class="col-12" id="correccionesCont"></div>

      <div class="col-12" id="itemsCont"></div>

      <div class="col-lg-4">
        ${tarjetaLista(`Mejores counters de ${nB}`, contraB, "selA", "Usar como tu héroe")}
      </div>
      <div class="col-lg-4">
        ${tarjetaLista(`${nA} domina a…`, domA, "selB", "Usar como enemigo")}
      </div>
      <div class="col-lg-4">
        ${tarjetaLista(`${nA} sufre contra…`, sufreA, "selB", "Usar como enemigo")}
      </div>

    </div>`;

  renderCorrecciones();
  cargarItems(a, b, token);
}

function actualizarPreviews() {
  $("previewA").innerHTML = previewHeroe(Number($("selA").value));
  $("previewB").innerHTML = previewHeroe(Number($("selB").value));
}

function escribirUrl(a, b) {
  try {
    const u = new URL(location.href);
    u.searchParams.set("a", a);
    u.searchParams.set("b", b);
    history.replaceState(null, "", u);
  } catch (e) {}
}

async function analizar() {
  const a = Number($("selA").value);
  const b = Number($("selB").value);
  actualizarPreviews();

  const cont = $("resultado");
  state.actual = null;
  if (!a || !b) {
    cont.innerHTML = alerta("info", "Elige un héroe y un enemigo para comparar.");
    return;
  }
  if (a === b) {
    cont.innerHTML = alerta("info", "Elige dos héroes distintos para ver el matchup.");
    return;
  }

  escribirUrl(a, b);
  const token = ++state.token;
  cont.innerHTML = cargando("Consultando partidas…");

  try {
    const filas = await obtenerFilas();
    if (token !== state.token) return;
    indexar(filas);
    renderResultado(a, b, token);
  } catch (e) {
    if (token !== state.token) return;
    cont.innerHTML = alerta("danger", `${esc(e.message)}
      <div class="mt-2"><button type="button" class="btn btn-sm btn-outline-light" id="btnReintentar">Reintentar</button></div>`);
  }
}

function poblarSelects() {
  const opciones = state.heroes
    .map((h) => `<option value="${h.id}">${esc(h.name)}</option>`)
    .join("");
  $("selA").innerHTML = opciones;
  $("selB").innerHTML = opciones;

  const p = new URLSearchParams(location.search);
  const ids = state.heroes.map((h) => h.id);
  const a = ids.includes(Number(p.get("a"))) ? Number(p.get("a")) : ids[0];
  let b = ids.includes(Number(p.get("b"))) ? Number(p.get("b")) : ids[Math.min(1, ids.length - 1)];
  if (a === b && ids.length > 1) b = ids.find((id) => id !== a);

  $("selA").value = String(a);
  $("selB").value = String(b);
}

function conectarEventos() {
  $("selA").addEventListener("change", analizar);
  $("selB").addEventListener("change", analizar);
  ["selDias", "selRango", "selMin", "chkLane", "chkItemsHero"].forEach((id) => $(id).addEventListener("change", analizar));

  $("btnSwap").addEventListener("click", () => {
    const a = $("selA").value;
    $("selA").value = $("selB").value;
    $("selB").value = a;
    analizar();
  });

  $("resultado").addEventListener("click", (ev) => {
    const slotBtn = ev.target.closest("[data-slot]");
    if (slotBtn) {
      state.slot = slotBtn.dataset.slot;
      renderItems();
      return;
    }
    const accion = ev.target.closest("[data-accion]");
    if (accion) {
      if (accion.dataset.accion === "guardar-correccion") guardarCorreccion();
      else if (accion.dataset.accion === "ir-login") cerrarSesion();
      return;
    }
    const borrar = ev.target.closest("[data-borrar]");
    if (borrar) {
      borrarCorreccion(borrar.dataset.borrar);
      return;
    }
    const btn = ev.target.closest("[data-hero]");
    if (btn) {
      $(btn.dataset.destino).value = btn.dataset.hero;
      analizar();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (ev.target.closest("#btnReintentar")) analizar();
  });
}

async function iniciarApp() {
  if (state.iniciando) return;
  if (state.appIniciada) {
    analizar();
    return;
  }

  state.iniciando = true;
  try {
    await Promise.all([cargarHeroes(), cargarRangos()]);
  } catch (e) {
    $("resultado").innerHTML = alerta("danger", `${esc(e.message)}
      <div class="mt-2"><button type="button" class="btn btn-sm btn-outline-light" onclick="location.reload()">Recargar</button></div>`);
    return;
  } finally {
    state.iniciando = false;
  }

  poblarSelects();
  conectarEventos();
  state.appIniciada = true;
  analizar();
}

function init() {
  conectarSesion();
  mostrarPantalla();
  if (leerSesion()) iniciarApp();
}

document.addEventListener("DOMContentLoaded", init);
