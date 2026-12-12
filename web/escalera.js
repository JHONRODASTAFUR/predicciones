/* Predicciones Fútbol · Escalera diaria (v3.4)
   Una sola apuesta por día (o ninguna), con cuota entre 1,30 y 1,50, y el seguimiento de tu capital.
   La apuesta del día la elige el programa (motor/escalera.py → DATOS.escalera): aquí se muestra, se compara con la cuota
   real que escribas de Betano y se lleva tu registro. Tú decides la cuota y la cantidad que apuestas: el programa
   aconseja, pero no bloquea. Tu capital se guarda solo en este dispositivo. */

let ESC = Object.assign({ inicial: 20.63, modo: "todo", pct: 2, tope: 0, stop: 30, dias: [], anteriores: [] }, leerLS("pf_escalera", {}));
if (!(ESC.inicial > 0) && !ESC.dias.length) ESC.inicial = 20.63;
let ESC_PROPIA = false;                    // true mientras se registra una apuesta elegida por el usuario
const guardarEsc = () => guardarLS("pf_escalera", ESC);
const soles = x => `S/ ${num(x)}`;
const gananciaEsc = a => a.estado === "ganada" ? a.monto * (a.cuota - 1) : a.estado === "perdida" ? -a.monto : 0;
const numero = id => parseFloat(String($(id)?.value ?? "").replace(",", "."));
const hoyEsc = () => claveDia(new Date().toISOString());
const RES_ESC = { gana: "ganada", pierde: "perdida", devuelve: "devuelta" };

function estadoEsc() {
  const orden = [...ESC.dias].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const hechas = orden.filter(a => a.estado === "ganada" || a.estado === "perdida");
  const ganadas = hechas.filter(a => a.estado === "ganada").length;
  let c = ESC.inicial, racha = 0;
  const serie = [{ c, e: null }];
  hechas.forEach(a => { c += gananciaEsc(a); racha = a.estado === "ganada" ? racha + 1 : 0; serie.push({ c, e: a.estado, f: a.fecha }); });
  const piso = ESC.inicial * (1 - ESC.stop / 100);
  return { hechas, ganadas, perdidas: hechas.length - ganadas, actual: c, piso, serie, racha,
    enJuego: orden.filter(a => a.estado === "pendiente").reduce((t, a) => t + a.monto, 0),
    sinCapital: ESC.dias.length > 0 && c <= 0.005,
    detenido: ESC.modo === "prudente" && ESC.inicial > 0 && c <= piso,     // la pausa solo existe en modo prudente
    cuotaMedia: hechas.length ? hechas.reduce((t, a) => t + a.cuota, 0) / hechas.length : null };
}

// anota sola el resultado de tus apuestas pendientes cuando el partido ya terminó
function sincronizarEsc() {
  let cambio = false;
  ESC.dias.filter(a => a.estado === "pendiente" && a.cod).forEach(a => {
    const dia = (DATOS?.escalera?.dias || []).find(d => d.fecha === a.fecha && d.pick?.id === a.id && d.pick?.cod === a.cod && RES_ESC[d.res]);
    if (dia) { a.estado = RES_ESC[dia.res]; cambio = true; return; }
    const m = DATOS?.partidos.find(x => x.id === a.id), ok = predicado(a.cod);     // otro dispositivo: se liquida con el marcador
    if (m?.fin && ok && m.h.g != null) { const [gl, gv] = m.apuesta_previa?.marcador_90 || [m.h.g, m.a.g]; a.estado = ok(gl, gv) ? "ganada" : "perdida"; cambio = true; }
  });
  if (cambio) guardarEsc();
}

// consejo del programa para una cuota: dice si compensa y cuál sería un importe prudente. Solo aconseja: no bloquea.
function consejoEsc(pick, cuota, st) {
  const reglas = DATOS.escalera.reglas, [min] = pick.tipo === "duplicadora" ? reglas.duplicadora : reglas.cuota;
  const ev = pick.p * (cuota - 1) - (1 - pick.p), evTxt = `${ev >= 0 ? "+" : "−"}${num(Math.abs(ev) * 100, 1)} %`;
  const no = texto => ({ prudente: 0, nivel: "no", texto, ev });
  if (pick.alerta && cuota >= pick.alerta) return no(`Cuota demasiado alta (${num(cuota)}): cuando la casa paga tanto suele haber una noticia que el modelo no conoce. Revisa bajas y alineación antes de apostar.`);
  if (cuota < min) return no(`Betano paga ${num(cuota)}, menos que el mínimo de tu escalera (${num(min)}): el programa no la recomienda porque no compensa el riesgo.`);
  let factor, nivel, texto;
  if (pick.minima && cuota >= pick.minima) { factor = 1; nivel = "si"; texto = `Supera la cuota mínima (${num(pick.minima)}): compensa el riesgo si la probabilidad es correcta (valor esperado ${evTxt}).`; }
  else if (pick.tipo === "duplicadora") return no(`No cumple: una duplicadora solo se recomienda si Betano paga ${num(pick.minima)} o más. Con ${num(cuota)} el valor esperado es ${evTxt}.`);
  else if (ev >= -0.07) { factor = 0.5; nivel = "duda"; texto = `Cuota normal de mercado: pagas el margen de la casa (valor esperado ${evTxt}). Para tener valor debería pagar ${num(pick.minima)} o más.`; }
  else return no(`Cuota baja para el riesgo (valor esperado ${evTxt}): el programa no la recomienda.`);
  if (pick.confianza === "media") factor *= 0.5;
  if (pick.tipo === "duplicadora") factor *= 0.5;
  let prudente = st.actual * ESC.pct / 100 * factor;
  if (ESC.tope > 0) prudente = Math.min(prudente, ESC.tope);
  return { prudente: Math.max(0, Math.floor(prudente * 100) / 100), nivel, texto, ev };
}

function graficoEsc(serie) {
  if (serie.length < 2) return `<p class="nota">El gráfico aparece cuando tengas al menos una apuesta resuelta.</p>`;
  const W = 640, H = 190, m = 26, vs = serie.map(s => s.c), lo = Math.min(...vs, ESC.inicial), hi = Math.max(...vs, ESC.inicial), r = (hi - lo) || 1;
  const x = i => m + i * (W - 2 * m) / (serie.length - 1), y = v => H - m - (v - lo) / r * (H - 2 * m);
  return `<svg class="esc-graf" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución del capital">
    <line x1="${m}" x2="${W - m}" y1="${y(ESC.inicial)}" y2="${y(ESC.inicial)}" stroke="#6B7A99" stroke-dasharray="4 5"/>
    <text x="${W - m}" y="${y(ESC.inicial) - 5}" text-anchor="end" font-size="10" fill="#6B7A99">capital inicial ${num(ESC.inicial)}</text>
    <polyline fill="none" stroke="url(#rg)" stroke-width="2.5" stroke-linejoin="round" points="${serie.map((s, i) => `${x(i).toFixed(1)},${y(s.c).toFixed(1)}`).join(" ")}"/>
    ${serie.map((s, i) => i ? `<circle cx="${x(i).toFixed(1)}" cy="${y(s.c).toFixed(1)}" r="4" fill="${s.e === "ganada" ? "#34d399" : "#FF637D"}"><title>${s.f}: ${s.e} · ${num(s.c)}</title></circle>` : "").join("")}
    <text x="${m}" y="14" font-size="10" fill="#9EACC8">máx. ${num(hi)}</text><text x="${m}" y="${H - 6}" font-size="10" fill="#9EACC8">mín. ${num(lo)}</text></svg>`;
}

function tarjetaPick(p, m, etiqueta) {
  const fecha = fmt(p.fecha, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false });
  return `<div class="esc-cab"><span class="esc-etq">${etiqueta}</span><span class="nota">${esc(nombreLiga(p.lg))} · ${esc(fecha)}</span></div>
    <div class="esc-eq">${logo(m?.h.logo)}<b>${esc(p.h)}</b><span class="nota">vs</span><b>${esc(p.a)}</b>${logo(m?.a.logo)}</div>
    <div class="esc-sel"><small>${esc(p.grupo || "Mercado")}</small>${esc(p.txt)}</div>
    <div class="cifras">
      <div class="cifra"><div class="t">Probabilidad estimada</div><div class="v">${pct(p.p)}</div><div class="t">rango ${rango([p.p10, p.p90])} · falla ~${Math.round((1 - p.p) * 10)} de cada 10</div></div>
      <div class="cifra"><div class="t">Nivel de confianza</div><div class="v" style="text-transform:capitalize">${esc(p.confianza)}</div><div class="t">calidad de los datos ${p.evidencia}/100</div></div>
      <div class="cifra"><div class="t">Cuota de referencia</div><div class="v">${num(p.cuota_ref)}</div><div class="t">${p.cuota_real ? `publicada por ${esc(p.proveedor || "la casa")}` : "estimada (este mercado no trae cuota publicada)"}</div></div>
      <div class="cifra"><div class="t">Cuota mínima con valor</div><div class="v">${p.minima ? num(p.minima) : "–"}</div><div class="t">cuota justa ${num(p.justa)}</div></div>
    </div>${respaldoEsc(p)}`;
}

// lo que de verdad pasó con este tipo de apuesta y lo que vale a la cuota de referencia (sin adornos)
function respaldoEsc(p) {
  const f = (DATOS.escalera.familias || []).find(x => x.nombre === p.familia);
  const ev = p.p * p.cuota_ref - 1, evTxt = `${ev >= 0 ? "+" : "−"}${num(Math.abs(ev) * 100, 1)}`;
  return `<div class="aviso ${ev >= 0 ? "info" : ""}"><b>Números reales de esta apuesta.</b>
    ${f ? ` Este tipo («${esc(f.nombre)}») se probó en ${miles(f.n)} apuestas ya terminadas: acertó el <b>${pct(f.real, 1)}</b> (prometía ${pct(f.prometia, 1)}).` : " Este tipo de apuesta todavía no tiene resultados reales suficientes."}
    A cuota ${num(p.cuota_ref)} hace falta acertar el <b>${pct(1 / p.cuota_ref, 1)}</b> para no perder y el programa le da ${pct(p.p, 1)}: por cada 100 soles el resultado esperado es <b>${evTxt} soles</b>.
    ${p.minima ? `Solo tiene valor si Betano paga <b>${num(p.minima)} o más</b>.` : ""}</div>`;
}

// formulario de registro: tú pones la cuota y la cantidad. `propia` añade partido y selección escritos a mano.
function formEsc(st, propia) {
  const todo = ESC.modo === "todo" && st.actual > 0 ? st.actual.toFixed(2) : "";
  return `<div class="form-linea esc-form">
      ${propia ? `<label>Partido<input id="esc-partido" placeholder="Equipo A vs Equipo B"></label><label>Selección<input id="esc-sel" placeholder="ej. Más de 1,5 goles"></label>` : ""}
      <label>Cuota en Betano<input id="esc-cuota" type="number" step="0.01" min="1.01" placeholder="ej. 1,35"></label>
      <label>Cantidad que apuestas (S/)<input id="esc-monto" type="number" step="0.01" min="0.01" value="${todo}" placeholder="ej. ${num(st.actual || 10)}"></label>
      <button class="boton" type="button" id="esc-todo" title="Poner todo tu capital actual">Todo mi capital (${soles(st.actual)})</button>
      <button class="boton primario" type="button" id="esc-registrar">Registrar apuesta</button></div>
    <div id="esc-veredicto" class="nota">Escribe la cuota que te da Betano y la cantidad que vas a poner. El programa no lee Betano.</div>`;
}

function pintarEscalera() {
  const cont = $("#v-escalera"), E = DATOS?.escalera;
  if (!DATOS) return;
  if (!E) { cont.innerHTML = `<h2>Escalera diaria</h2><div class="vacio">La escalera se calcula en la próxima actualización. Pulsa «Actualizar ahora».</div>`; return; }
  sincronizarEsc();
  const st = estadoEsc(), hoy = E.hoy, fechaHoy = hoyEsc(), alDia = hoy.fecha === fechaHoy;
  const p = alDia ? hoy.pick : null, m = p && DATOS.partidos.find(x => x.id === p.id);
  const mia = ESC.dias.find(a => a.fecha === fechaHoy), empezo = p && Date.parse(p.fecha) <= Date.now();
  const [cmin, cmax] = E.reglas.cuota, prov = hoy.estado === "provisional", M = E.medido || {};
  const seguidos = n => `${num(Math.pow(M.acierto || 0.7, n) * 100, 0)} de cada 100`;
  const libre =!mia && !st.sinCapital, conPick = p && !hoy.res && !empezo, propia = libre && (ESC_PROPIA || !conPick);
  const registrada = mia ? `<div class="aviso info">Ya registraste la apuesta de hoy: <b>${soles(mia.monto)}</b> a cuota <b>${num(mia.cuota)}</b> en «${esc(mia.sel)}». ${mia.estado === "pendiente" ? `Si acierta ganas ${soles(mia.monto * (mia.cuota - 1))}.` : `Resultado: ${mia.estado}.`} Una sola por día; para corregirla, bórrala en «Mi historial».</div>` : "";
  const sinCap = st.sinCapital ? `<div class="aviso error"><b>Tu capital quedó en ${soles(st.actual)}: esta escalera terminó.</b> Para empezar otra, pulsa el botón; luego puedes cambiar el capital inicial. <div class="acciones"><button class="boton primario" id="esc-nueva">Empezar una escalera nueva</button></div></div>` : "";
  let dia;
  if (!alDia) dia = `<div class="vacio">Todavía no se calcula la apuesta de hoy (los datos son del ${esc(hoy.fecha)}). Pulsa «Actualizar ahora».</div>`;
  else if (!p) dia = `<div class="esc-no"><b>${esc(hoy.mensaje || "HOY NO HAY UNA APUESTA RECOMENDABLE")}</b>
      <p>Ningún partido de hoy pasó el filtro de seguridad con una cuota entre ${num(cmin)} y ${num(cmax)}. No se fuerza una apuesta: se vuelve a mirar en cada actualización y mañana.</p>
      ${hoy.cambio ? `<p><b>Hoy se retiró la elección:</b> ${esc(hoy.cambio)}.</p>` : ""}
      ${lista(hoy.motivos, "")}</div>`;
  else dia = `<div class="esc-dia">${tarjetaPick(p, m, p.tipo === "duplicadora" ? "Apuesta del día · duplicadora con valor" : prov ? "Elección provisional · todavía puede cambiar" : "Apuesta del día · confirmada")}
      ${prov && !empezo ? `<div class="aviso"><b>Aún no está confirmada.</b> Se vuelve a revisar en cada actualización (cuotas, bajas, alineación) y queda firme ${hoy.confirma ? `a las <b>${esc(fmt(hoy.confirma, { hour: "2-digit", minute: "2-digit", hour12: false }))}</b>` : "3 horas antes del partido"}. Si deja de cumplir el filtro se cambia por otra o el día queda sin apuesta. Lo más seguro es esperar a que diga «confirmada».</div>` : ""}
      ${hoy.cambio ? `<div class="aviso info"><b>Hoy se cambió la elección:</b> ${esc(hoy.cambio)}.</div>` : ""}
      ${hoy.aviso ? `<div class="aviso error"><b>Cambió una condición después de elegirla:</b> ${esc(hoy.aviso)}. Si todavía no apostaste, tenlo en cuenta.</div>` : ""}
      ${hoy.res ? `<div class="veredicto-ia ${hoy.res === "gana" ? "condicional" : "no"}"><b>Resultado: ${hoy.res === "gana" ? "GANADA" : hoy.res === "pierde" ? "PERDIDA" : esc(hoy.res)}</b><span>${hoy.marcador ? `marcador ${hoy.marcador[0]}-${hoy.marcador[1]}` : ""}</span></div>`
        : empezo ? `<div class="aviso">El partido ya empezó: esta recomendación ya no sirve para apostar.</div>` : ""}
      ${libre && conPick && !propia ? formEsc(st, false) + `<p class="nota"><button class="mini-btn" id="esc-otra">Prefiero registrar otra apuesta</button> elegida por mí, en vez de esta.</p>` : ""}
      <div class="acciones"><button class="boton" data-id="${p.id}">Ver el análisis completo del partido</button></div></div>`;
  if (propia) dia += `<div class="esc-dia" style="margin-top:12px"><div class="esc-cab"><span class="esc-etq">Apuesta elegida por mí</span><span class="nota">el programa no la analiza: solo la registra en tu escalera</span></div>
      ${formEsc(st, true)}${conPick ? `<p class="nota"><button class="mini-btn" id="esc-volver">Volver a la apuesta del día</button></p>` : ""}</div>`;
  const dp = alDia && p?.tipo !== "duplicadora" ? hoy.duplicadora : null, mdp = dp && DATOS.partidos.find(x => x.id === dp.id);
  const R = E.retro || {}, res = E.resumen || {};
  cont.innerHTML = `<h2>Escalera diaria <small class="nota">una sola apuesta al día, o ninguna</small></h2>
    <p class="nota">El programa propone la selección más probable del día con cuota entre <b>${num(cmin)} y ${num(cmax)}</b>, solo entre partidos que pasan el filtro de seguridad y solo en tipos de apuesta ya probados con resultados reales. Tú pones la cuota real y la cantidad. <b>No es una apuesta segura:</b> a esas cuotas se falla cerca de 3 de cada 10 veces.</p>
    ${M.n >= 100 ? `<div class="aviso ${M.acierto < M.necesario ? "error" : "info"}"><b>Lo medido con ${miles(M.n)} apuestas reales de cuota ${num(cmin)}–${num(cmax)}:</b> el programa acertó el <b>${pct(M.acierto, 1)}</b> (prometía ${pct(M.prometia, 1)}), pero a esa cuota hace falta acertar el <b>${pct(M.necesario, 1)}</b> para no perder. Resultado: <b>${M.rendimiento >= 0 ? "+" : "−"}${num(Math.abs(M.rendimiento) * 100, 1)} soles por cada 100 apostados</b>. ${M.acierto < M.necesario ? "El análisis acierta lo que dice, pero el margen de la casa pesa más: en este rango de cuotas, a la larga se pierde. Solo cambia si Betano paga la «cuota mínima con valor» o más." : ""}</div>` : ""}
    <div class="panel-dos"><div>
      <div class="bloque"><h3>Apuesta del día <small>${alDia ? `revisada ${hoy.elegida ? haceCuanto(hoy.elegida) : ""} · ${prov ? "provisional hasta 3 h antes del partido" : "ya no cambia"}` : ""}</small></h3>${sinCap}${registrada}${dia}</div>
      ${p ? `<div class="bloque"><h3>Análisis de riesgo</h3><div class="listas">
          <div class="caja lista-ia fav"><h4>Factores favorables</h4>${lista(p.favorables, "Ningún dato destaca: se apoya solo en la probabilidad.")}</div>
          <div class="caja lista-ia rie"><h4>Factores desfavorables</h4>${lista(p.desfavorables, "Sin datos en contra destacables.")}</div>
          <div class="caja lista-ia inv"><h4>Riesgos detectados</h4>${lista(p.riesgos, "Sin riesgos detectados en los datos.")}</div></div>
        <div class="datos-ia"><span class="dato-chip ${p.cuota_real ? "firme" : "est"}">${p.cuota_real ? `Cuota publicada (${esc(p.proveedor || "")})` : "Cuota estimada: confirma la real en Betano"}</span>
          <span class="dato-chip ${p.datos.cuotas ? "firme" : "est"}">${p.datos.cuotas ? `Probabilidad anclada a las cuotas de ${esc(p.datos.cuotas)}` : "Sin cuotas de referencia"}</span>
          <span class="dato-chip ${p.datos.alineacion === "confirmada" ? "firme" : "est"}">Alineación ${esc(p.datos.alineacion || "sin datos")}</span>
          <span class="dato-chip ${p.datos.simulacion_estable ? "firme" : "est"}">${miles(DATOS.simulacion?.n || 10000)} simulaciones ${p.datos.simulacion_estable ? "estables" : "con variación alta"}</span>
          <span class="dato-chip">Datos del modelo: confianza ${esc(p.datos.conf || "–")}</span><span class="dato-chip">${p.datos.noticias} titulares de noticias revisados</span></div>
        <p class="nota">Probabilidad y confianza no son lo mismo: la probabilidad dice cada cuánto se acierta; la confianza, qué tan fiables son los datos con que se calculó.</p></div>` : ""}
      <div class="bloque"><h3>¿Y una duplicadora? <small>cuota cerca de 2,00</small></h3>
        <p class="nota"><b>No existe una duplicadora segura.</b> Una cuota de 2,00 significa que el mercado le da cerca de la mitad de las veces. El programa solo la recomienda si Betano paga más que la cuota mínima calculada, y eso ocurre muy pocas veces.</p>
        ${dp ? `<details class="todas"><summary>Ver la candidata de hoy (acierta cerca de ${Math.round(dp.p * 100)} de cada 100)</summary><div class="esc-dia" style="margin-top:8px">${tarjetaPick(dp, mdp, "Candidata a duplicadora · riesgo alto")}
            <div class="form-linea esc-form"><label>Cuota real en Betano<input id="dup-cuota" type="number" step="0.01" min="1.01" placeholder="necesita ${num(dp.minima)} o más"></label></div>
            <div id="dup-veredicto" class="nota">Escribe la cuota de Betano para saber si cumple el criterio.</div></div></details>`
          : `<p class="nota">${p?.tipo === "duplicadora" ? "La apuesta de hoy ya es una duplicadora que cumple el criterio." : "Hoy ninguna selección cerca de 2,00 pasa el filtro de seguridad."}</p>`}</div>
    </div><div>
      <div class="bloque"><h3>Progreso de mi escalera <small>se guarda solo en este dispositivo</small></h3>
        ${st.detenido ? `<div class="aviso error"><b>Aviso de tu tope.</b> Tu capital bajó al tope de pérdida que fijaste (${soles(st.piso)}).</div>` : ""}
        <div class="kpis">${kpi("Capital actual", soles(st.actual), `inicial ${soles(ESC.inicial)}${st.enJuego ? ` · en juego ${soles(st.enJuego)}` : ""}`)}
          <div class="kpi"><div class="tit">Rentabilidad acumulada</div><div class="val" style="background:none;color:${st.actual >= ESC.inicial ? "var(--verde)" : "var(--rojo)"}">${ESC.inicial > 0 ? pp(st.actual / ESC.inicial - 1).replace(" pp", " %") : "–"}</div><div class="sub">${st.actual >= ESC.inicial ? "+" : "−"}${soles(Math.abs(st.actual - ESC.inicial))}</div></div>
          ${kpi("Días jugados", st.hechas.length, `${st.ganadas} ganadas · ${st.perdidas} perdidas`)}
          ${kpi("Aciertos", st.hechas.length ? pct(st.ganadas / st.hechas.length) : "–", st.cuotaMedia ? `cuota media ${num(st.cuotaMedia)} · necesitas ${pct(1 / st.cuotaMedia)} para no perder` : "aún sin apuestas resueltas")}
          ${kpi("Escalones seguidos", st.racha, "aciertos consecutivos ahora")}</div>
        ${graficoEsc(st.serie)}</div>
      <div class="bloque"><h3>Mi capital</h3><div class="form-linea">
        <label>Capital inicial (S/)<input id="esc-ini" type="number" min="0" step="0.01" value="${ESC.inicial || ""}"></label>
        <label>Cantidad que se propone<select id="esc-modo"><option value="todo"${ESC.modo === "todo" ? " selected" : ""}>Todo mi capital en cada apuesta</option><option value="prudente"${ESC.modo === "prudente" ? " selected" : ""}>Un porcentaje prudente</option></select></label>
        ${ESC.modo === "prudente" ? `<label>Por apuesta (% del capital)<input id="esc-pct" type="number" min="0.5" max="100" step="0.5" value="${ESC.pct}"></label>
          <label>Tope por apuesta (S/, 0 = sin tope)<input id="esc-tope" type="number" min="0" step="1" value="${ESC.tope}"></label>
          <label>Avisarme si pierdo (% del inicial)<input id="esc-stop" type="number" min="5" max="100" step="5" value="${ESC.stop}"></label>` : ""}
        <button class="boton" id="esc-guardar">Guardar</button></div>
        <p class="nota">${ESC.modo === "todo" ? `<b>Vas con todo en cada apuesta:</b> si aciertas, el capital crece con la cuota; si fallas una sola vez, queda en cero y la escalera termina. Con el acierto real medido (${pct(M.acierto || 0.7, 1)}), encadenar 5 días seguidos sale ${seguidos(5)} veces y 10 días seguidos, ${seguidos(10)}.` : "El importe propuesto es un porcentaje de tu capital actual."} La cantidad siempre la decides tú al registrar. Usa solo dinero que no necesites para tus gastos.</p></div>
      <div class="bloque"><h3>Mi historial <small>${ESC.dias.length} apuestas</small></h3>
        ${ESC.dias.length ? `<table class="t"><tr><th>Fecha</th><th>Partido</th><th>Selección</th><th class="num">Cuota</th><th class="num">Cantidad</th><th>Resultado</th><th></th></tr>
          ${[...ESC.dias].sort((a, b) => b.fecha.localeCompare(a.fecha)).map(a => `<tr><td>${esc(a.fecha.slice(5))}</td><td>${esc(a.partido)}</td><td>${esc(a.sel)}</td><td class="num">${num(a.cuota)}</td><td class="num">${soles(a.monto)}</td>
            <td>${a.estado === "pendiente" ? ["ganada", "perdida", "devuelta"].map(e => `<button class="mini-btn" data-esc-res="${a.fecha}" data-e="${e}">${e}</button>`).join("") : `<span class="res-ap ${{ ganada: "gana", perdida: "pierde", devuelta: "devuelve" }[a.estado]}">${a.estado.toUpperCase()}</span> <span class="nota">${gananciaEsc(a) >= 0 ? "+" : "−"}${soles(Math.abs(gananciaEsc(a)))}</span>`}</td>
            <td class="num"><button class="x-btn" data-esc-borrar="${a.fecha}" title="Borrar">✕</button></td></tr>`).join("")}</table>
          <p class="nota">El resultado de la apuesta del día se anota solo cuando el partido termina; las que eliges tú las marcas con los botones.</p><div class="acciones"><button class="boton" id="esc-reiniciar">Empezar una escalera nueva</button></div>` : `<p class="nota">Aún no registras apuestas en tu escalera.</p>`}
        ${(ESC.anteriores || []).length ? `<p class="nota">Escaleras anteriores: ${ESC.anteriores.map(x => `${esc(x.fin.slice(5))} (${x.ganadas} de ${x.dias}, de ${num(x.inicial)} a ${num(x.final)})`).join(" · ")}</p>` : ""}</div>
    </div></div>
    <div class="bloque"><h3>Cómo le va a esta regla <small>resultados reales, sin adornos</small></h3>
      <div class="kpis">${kpi("Escalera del programa", res.apuestas ? `${res.ganadas} de ${res.apuestas}` : "0", res.apuestas ? `acierto ${pct(res.acierto, 1)} · prometía ${pct(res.prob_media, 1)} · ${res.dias_sin_apuesta} días sin apuesta` : "empieza a contar desde hoy")}
        ${R.dias >= 5 ? kpi("Prueba con el historial", `${R.ganadas} de ${R.dias}`, `acierto ${pct(R.acierto, 1)} · prometía ${pct(R.prob_media, 1)}`) : kpi("Prueba con el historial", "–", "todavía hay pocos días guardados")}
        ${R.dias >= 5 ? `<div class="kpi ${R.acierto < R.acierto_necesario ? "alerta" : ""}"><div class="tit">Acierto necesario para no perder</div><div class="val">${pct(R.acierto_necesario, 1)}</div><div class="sub">con cuota media ${num(R.cuota_media)}</div></div>
          <div class="kpi"><div class="tit">100 soles habrían terminado en</div><div class="val" style="background:none;color:${R.capital_final >= 100 ? "var(--verde)" : "var(--rojo)"}">${num(R.capital_final)}</div><div class="sub">apostando ${num(R.stake * 100, 0)} % cada día · rendimiento ${pp(R.rendimiento).replace(" pp", " %")} por sol</div></div>` : ""}</div>
      ${R.dias >= 5 ? `<p class="nota">Prueba aproximada del ${esc(R.desde)} al ${esc(R.hasta)}: usa las apuestas que el programa guardó antes de cada partido y cuotas casi siempre estimadas. Son pocos días: un resultado bueno o malo aquí puede ser azar.</p>` : ""}
      ${(E.dias || []).length ? `<details class="todas"><summary>Ver las apuestas del día elegidas por el programa</summary><table class="t"><tr><th>Fecha</th><th>Partido</th><th>Selección</th><th class="num">Prob.</th><th class="num">Cuota ref.</th><th>Resultado</th></tr>
        ${E.dias.map(d => d.pick ? `<tr><td>${esc(d.fecha.slice(5))}</td><td>${esc(d.pick.h)} vs ${esc(d.pick.a)}</td><td>${esc(d.pick.txt)}</td><td class="num">${pct(d.pick.p)}</td><td class="num">${num(d.pick.cuota_ref)}</td><td>${d.res ? `<span class="res-ap ${d.res === "gana" ? "gana" : d.res === "pierde" ? "pierde" : "devuelve"}">${esc(d.res.toUpperCase())}</span>` : `<span class="nota">pendiente</span>`}</td></tr>`
          : `<tr><td>${esc(d.fecha.slice(5))}</td><td colspan="5" class="nota">sin apuesta recomendable</td></tr>`).join("")}</table></details>` : ""}
      <p class="nota"><b>Lectura honesta:</b> las probabilidades salen de las cuotas del mercado, así que en promedio la casa conserva su margen. La escalera ayuda a elegir mejor, pero no convierte las apuestas en un ingreso seguro: el capital puede bajar o perderse. Solo mayores de 18 años. Si apostar te causa estrés o deudas: Línea 113, opción 5 (MINSA).</p></div>`;

  // --- eventos
  cont.querySelectorAll("button[data-id]").forEach(b => b.onclick = () => abrirDetalle(b.dataset.id));
  if ($("#esc-otra")) $("#esc-otra").onclick = () => { ESC_PROPIA = true; pintarEscalera(); };
  if ($("#esc-volver")) $("#esc-volver").onclick = () => { ESC_PROPIA = false; pintarEscalera(); };
  const nueva = () => {
    if (!confirm("Se cerrará la escalera actual y su historial pasará a «Escaleras anteriores». ¿Empezar una nueva?")) return;
    if (st.hechas.length) (ESC.anteriores = ESC.anteriores || []).push({ fin: fechaHoy, dias: st.hechas.length, ganadas: st.ganadas, inicial: ESC.inicial, final: Math.round(st.actual * 100) / 100 });
    ESC.dias = []; ESC.anteriores = ESC.anteriores.slice(-8); guardarEsc(); pintarEscalera(); toast("Escalera nueva: revisa tu capital inicial");
  };
  if ($("#esc-nueva")) $("#esc-nueva").onclick = nueva;
  if ($("#esc-reiniciar")) $("#esc-reiniciar").onclick = nueva;
  const cuotaIn = $("#esc-cuota");
  if (cuotaIn) {
    const montoIn = $("#esc-monto"), out = $("#esc-veredicto"), pick = propia ? null : p;
    const consejo = () => {
      const o = numero("#esc-cuota"), monto = numero("#esc-monto");
      if (!(o > 1)) { out.className = "nota"; out.textContent = "Escribe la cuota que te da Betano y la cantidad que vas a poner."; return; }
      let html = "", nivel = "duda";
      if (pick) { const r = consejoEsc(pick, o, st); nivel = r.nivel; html = `${esc(r.texto)}${r.prudente > 0 ? ` Un importe prudente sería ${soles(r.prudente)}.` : ""}`; }
      else html = "Apuesta elegida por ti: el programa no la analizó, solo la registra.";
      if (monto > 0) {
        const cap = Math.max(st.actual, monto);       // si apuestas más de lo registrado, el capital se ajusta a esa cantidad
        html += `<br>Con <b>${soles(monto)}</b> a cuota <b>${num(o)}</b>: si aciertas ganas <b>${soles(monto * (o - 1))}</b> y tu capital pasa a <b>${soles(cap + monto * (o - 1))}</b>; si fallas pierdes ${soles(monto)} y queda en <b>${soles(cap - monto)}</b>.`;
        if (monto > st.actual + 0.005) html += `<br>Es más que tu capital registrado (${soles(st.actual)}): al registrarla, tu capital se ajusta solo a ${soles(monto)}.`;
        if (monto >= cap - 0.005) html += `<br><b>Vas con todo:</b> un solo fallo deja la escalera en cero.${pick ? ` Con ${pct(pick.p)} de acierto por día, encadenar 5 aciertos seguidos pasa cerca de ${Math.round(pick.p ** 5 * 100)} de cada 100 veces, y 10 seguidos, ${Math.round(pick.p ** 10 * 100)} de cada 100.` : ""}`;
      }
      out.className = `veredicto ${nivel}`; out.innerHTML = html;
    };
    cuotaIn.oninput = montoIn.oninput = consejo;
    $("#esc-todo").onclick = () => { montoIn.value = st.actual.toFixed(2); consejo(); };
    $("#esc-registrar").onclick = () => {
      const o = numero("#esc-cuota"), monto = Math.round(numero("#esc-monto") * 100) / 100;
      if (!(o > 1)) return toast("Escribe la cuota (mayor que 1)");
      if (!(monto > 0)) return toast("Escribe la cantidad que vas a apostar");
      // sin restricciones: si pones más de lo que había registrado, se entiende que añadiste dinero y el capital se ajusta
      if (monto > st.actual + 0.005) ESC.inicial = Math.round((ESC.inicial + monto - st.actual) * 100) / 100;
      const base = pick ? { id: pick.id, cod: pick.cod, partido: `${pick.h} vs ${pick.a}`, liga: pick.lg, sel: pick.txt, tipo: pick.tipo }
        : { id: "propia-" + Date.now(), cod: null, partido: $("#esc-partido").value.trim(), sel: $("#esc-sel").value.trim(), tipo: "propia" };
      if (!base.partido || !base.sel) return toast("Escribe el partido y la selección");
      ESC.dias.push(Object.assign(base, { fecha: fechaHoy, cuota: o, monto, estado: "pendiente" }));
      ESC_PROPIA = false; guardarEsc(); pintarEscalera(); toast(`Apuesta registrada: ${soles(monto)} a cuota ${num(o)}`);
    };
    if (numero("#esc-monto") > 0) consejo();
  }
  const dupIn = $("#dup-cuota");
  if (dupIn) dupIn.oninput = () => {
    const o = numero("#dup-cuota"), out = $("#dup-veredicto");
    if (!(o > 1)) { out.className = "nota"; out.textContent = "Escribe la cuota de Betano para saber si cumple el criterio."; return; }
    const r = consejoEsc(dp, o, st);
    out.className = `veredicto ${r.nivel}`;
    out.innerHTML = r.nivel === "si" ? `Cumple el criterio: ${esc(r.texto)} Aun así falla cerca de ${Math.round((1 - dp.p) * 10)} de cada 10 veces. Recuerda: una sola apuesta por día; si eliges esta, regístrala con «Prefiero registrar otra apuesta».` : esc(r.texto);
  };
  $("#esc-guardar").onclick = () => {
    const lim = (v, a, b, d) => Math.min(b, Math.max(a, isFinite(v) ? v : d));
    ESC.inicial = Math.max(0, Math.round((numero("#esc-ini") || 0) * 100) / 100);
    ESC.modo = $("#esc-modo").value === "prudente" ? "prudente" : "todo";
    if ($("#esc-pct")) Object.assign(ESC, { pct: lim(numero("#esc-pct"), 0.5, 100, 2), tope: Math.max(0, numero("#esc-tope") || 0), stop: lim(numero("#esc-stop"), 5, 100, 30) });
    guardarEsc(); pintarEscalera(); toast("Capital guardado");
  };
  cont.querySelectorAll("[data-esc-res]").forEach(b => b.onclick = () => { ESC.dias.find(a => a.fecha === b.dataset.escRes).estado = b.dataset.e; guardarEsc(); pintarEscalera(); });
  cont.querySelectorAll("[data-esc-borrar]").forEach(b => b.onclick = () => { if (confirm("¿Borrar esta apuesta de tu escalera?")) { ESC.dias = ESC.dias.filter(a => a.fecha !== b.dataset.escBorrar); guardarEsc(); pintarEscalera(); } });
}
window.PF_vistas.escalera = pintarEscalera;
if (DATOS && UI.vista === "escalera") pintarEscalera();
