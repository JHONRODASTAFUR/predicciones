/* Predicciones Fútbol · Escalera diaria (v3.3)
   Una sola apuesta por día (o ninguna), con cuota entre 1,30 y 1,50, y el seguimiento de tu capital.
   La apuesta del día la elige el programa (motor/escalera.py → DATOS.escalera): aquí solo se muestra, se compara con la
   cuota real que escribas de Betano y se lleva tu registro. Tu capital se guarda solo en este dispositivo. */

let ESC = Object.assign({ inicial: 0, pct: 2, tope: 0, stop: 30, dias: [] }, leerLS("pf_escalera", {}));
const guardarEsc = () => guardarLS("pf_escalera", ESC);
const soles = x => `S/ ${num(x)}`;
const gananciaEsc = a => a.estado === "ganada" ? a.monto * (a.cuota - 1) : a.estado === "perdida" ? -a.monto : 0;
const numero = id => parseFloat(String($(id)?.value ?? "").replace(",", "."));
const RES_ESC = { gana: "ganada", pierde: "perdida", devuelve: "devuelta" };

function estadoEsc() {
  const orden = [...ESC.dias].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const hechas = orden.filter(a => a.estado === "ganada" || a.estado === "perdida");
  const ganadas = hechas.filter(a => a.estado === "ganada").length;
  let c = ESC.inicial;
  const serie = [{ c, e: null }];
  hechas.forEach(a => { c += gananciaEsc(a); serie.push({ c, e: a.estado, f: a.fecha }); });
  const piso = ESC.inicial * (1 - ESC.stop / 100);
  return { hechas, ganadas, perdidas: hechas.length - ganadas, actual: c, piso, serie, detenido: ESC.inicial > 0 && c <= piso,
    cuotaMedia: hechas.length ? hechas.reduce((t, a) => t + a.cuota, 0) / hechas.length : null };
}

// anota sola el resultado de tus apuestas pendientes cuando el partido ya terminó
function sincronizarEsc() {
  let cambio = false;
  ESC.dias.filter(a => a.estado === "pendiente").forEach(a => {
    const dia = (DATOS?.escalera?.dias || []).find(d => d.fecha === a.fecha && d.pick?.id === a.id && d.pick?.cod === a.cod && RES_ESC[d.res]);
    if (dia) { a.estado = RES_ESC[dia.res]; cambio = true; return; }
    const m = DATOS?.partidos.find(x => x.id === a.id), ok = predicado(a.cod);     // otro dispositivo: se liquida con el marcador
    if (m?.fin && ok && m.h.g != null) { const [gl, gv] = m.apuesta_previa?.marcador_90 || [m.h.g, m.a.g]; a.estado = ok(gl, gv) ? "ganada" : "perdida"; cambio = true; }
  });
  if (cambio) guardarEsc();
}

// importe prudente: un porcentaje fijo del capital ACTUAL (baja solo después de perder; nunca se dobla para recuperar)
function importeEsc(pick, cuota, st) {
  const reglas = DATOS.escalera.reglas, [min] = pick.tipo === "duplicadora" ? reglas.duplicadora : reglas.cuota;
  const ev = pick.p * (cuota - 1) - (1 - pick.p), evTxt = `${ev >= 0 ? "+" : "−"}${num(Math.abs(ev) * 100, 1)} %`;
  const no = texto => ({ monto: 0, nivel: "no", texto, ev });
  if (!(ESC.inicial > 0)) return { monto: 0, nivel: "duda", texto: "Define tu capital inicial más abajo para calcular el importe.", ev };
  if (st.detenido) return no(`Escalera en pausa: tu capital bajó al tope de pérdida que tú fijaste (${soles(st.piso)}). No se sugiere importe.`);
  if (pick.alerta && cuota >= pick.alerta) return no(`Cuota demasiado alta (${num(cuota)}): cuando la casa paga tanto suele haber una noticia que el modelo no conoce. Revisa bajas y alineación; hoy mejor no.`);
  if (cuota < min) return no(`Betano paga ${num(cuota)}, menos que el mínimo de tu escalera (${num(min)}): no compensa el riesgo. Hoy mejor no apostar.`);
  let factor, nivel, texto;
  if (pick.minima && cuota >= pick.minima) { factor = 1; nivel = "si"; texto = `Supera la cuota mínima (${num(pick.minima)}): compensa el riesgo si la probabilidad es correcta (valor esperado ${evTxt}).`; }
  else if (pick.tipo === "duplicadora") return no(`No cumple: una duplicadora solo se acepta si Betano paga ${num(pick.minima)} o más. Con ${num(cuota)} el valor esperado es ${evTxt}.`);
  else if (ev >= -0.07) { factor = 0.5; nivel = "duda"; texto = `Cuota normal de mercado: pagas el margen de la casa (valor esperado ${evTxt}), así que el importe va a la mitad. Para tener valor debería pagar ${num(pick.minima)} o más.`; }
  else return no(`Cuota baja para el riesgo (valor esperado ${evTxt}): hoy mejor no apostar.`);
  if (pick.confianza === "media") factor *= 0.5;
  if (pick.tipo === "duplicadora") factor *= 0.5;
  let monto = st.actual * ESC.pct / 100 * factor;
  if (ESC.tope > 0) monto = Math.min(monto, ESC.tope);
  return { monto: Math.max(0, Math.floor(monto * 10) / 10), nivel, texto, ev, factor };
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
    </div>`;
}

function pintarEscalera() {
  const cont = $("#v-escalera"), E = DATOS?.escalera;
  if (!DATOS) return;
  if (!E) { cont.innerHTML = `<h2>Escalera diaria</h2><div class="vacio">La escalera se calcula en la próxima actualización. Pulsa «Actualizar ahora».</div>`; return; }
  sincronizarEsc();
  const st = estadoEsc(), hoy = E.hoy, alDia = hoy.fecha === claveDia(new Date().toISOString());
  const p = alDia ? hoy.pick : null, m = p && DATOS.partidos.find(x => x.id === p.id);
  const mia = ESC.dias.find(a => a.fecha === hoy.fecha), empezo = p && Date.parse(p.fecha) <= Date.now();
  const [cmin, cmax] = E.reglas.cuota;
  let dia;
  if (!alDia) dia = `<div class="vacio">Todavía no se calcula la apuesta de hoy (los datos son del ${esc(hoy.fecha)}). Pulsa «Actualizar ahora».</div>`;
  else if (!p) dia = `<div class="esc-no"><b>${esc(hoy.mensaje || "HOY NO HAY UNA APUESTA RECOMENDABLE")}</b>
      <p>Ningún partido de hoy pasó el filtro de seguridad con una cuota entre ${num(cmin)} y ${num(cmax)}. No se fuerza una apuesta: mañana se vuelve a mirar.</p>
      ${lista(hoy.motivos, "")}</div>`;
  else dia = `<div class="esc-dia">${tarjetaPick(p, m, p.tipo === "duplicadora" ? "Apuesta del día · duplicadora con valor" : "Apuesta del día")}
      ${hoy.aviso ? `<div class="aviso error"><b>Cambió una condición después de elegirla:</b> ${esc(hoy.aviso)}. Si todavía no apostaste, hoy mejor no apuestes.</div>` : ""}
      ${hoy.res ? `<div class="veredicto-ia ${hoy.res === "gana" ? "condicional" : "no"}"><b>Resultado: ${hoy.res === "gana" ? "GANADA" : hoy.res === "pierde" ? "PERDIDA" : esc(hoy.res)}</b><span>${hoy.marcador ? `marcador ${hoy.marcador[0]}-${hoy.marcador[1]}` : ""}</span></div>`
        : empezo ? `<div class="aviso">El partido ya empezó: esta recomendación ya no sirve para apostar.</div>`
        : mia ? `<div class="aviso info">Ya registraste la apuesta de hoy: ${soles(mia.monto)} a cuota ${num(mia.cuota)}. Una sola por día.</div>`
        : `<div class="form-linea esc-form"><label>Cuota real en Betano<input id="esc-cuota" type="number" step="0.01" min="1.01" placeholder="entre ${num(cmin)} y ${num(cmax)}"></label>
            <label>Importe a apostar (S/)<input id="esc-monto" type="number" step="0.1" min="0" placeholder="se calcula solo"></label>
            <button class="boton primario" id="esc-registrar" disabled>Registrar en mi escalera</button></div>
          <div id="esc-veredicto" class="nota">Busca este mercado en Betano y escribe la cuota que te ofrece. El programa no lee Betano.</div>`}
      <div class="acciones"><button class="boton" data-id="${p.id}">Ver el análisis completo del partido</button></div></div>`;
  const dp = alDia && p?.tipo !== "duplicadora" ? hoy.duplicadora : null, mdp = dp && DATOS.partidos.find(x => x.id === dp.id);
  const R = E.retro || {}, res = E.resumen || {};
  cont.innerHTML = `<h2>Escalera diaria <small class="nota">una sola apuesta al día, o ninguna</small></h2>
    <p class="nota">Elige la selección más probable del día con cuota entre <b>${num(cmin)} y ${num(cmax)}</b> entre los partidos que pasan el filtro de seguridad. <b>No es una apuesta segura:</b> a esas cuotas se falla cerca de 3 de cada 10 veces. No se usan combinadas ni se sube el importe para recuperar pérdidas.</p>
    <div class="panel-dos"><div>
      <div class="bloque"><h3>Apuesta del día <small>${alDia ? `elegida ${hoy.elegida ? haceCuanto(hoy.elegida) : ""} · no cambia durante el día` : ""}</small></h3>${dia}</div>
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
        <p class="nota"><b>No existe una duplicadora segura.</b> Una cuota de 2,00 significa que el mercado le da cerca de la mitad de las veces. Solo pasa a ser la apuesta del día si Betano paga más que la cuota mínima calculada, y eso ocurre muy pocas veces.</p>
        ${dp ? `<details class="todas"><summary>Ver la candidata de hoy (acierta cerca de ${Math.round(dp.p * 100)} de cada 100)</summary><div class="esc-dia" style="margin-top:8px">${tarjetaPick(dp, mdp, "Candidata a duplicadora · riesgo alto")}
            <div class="form-linea esc-form"><label>Cuota real en Betano<input id="dup-cuota" type="number" step="0.01" min="1.01" placeholder="necesita ${num(dp.minima)} o más"></label></div>
            <div id="dup-veredicto" class="nota">Escribe la cuota de Betano para saber si cumple el criterio.</div></div></details>`
          : `<p class="nota">${p?.tipo === "duplicadora" ? "La apuesta de hoy ya es una duplicadora que cumple el criterio." : "Hoy ninguna selección cerca de 2,00 pasa el filtro de seguridad."}</p>`}</div>
    </div><div>
      <div class="bloque"><h3>Progreso de mi escalera <small>se guarda solo en este dispositivo</small></h3>
        ${st.detenido ? `<div class="aviso error"><b>Escalera en pausa.</b> Tu capital llegó al tope de pérdida que fijaste (${soles(st.piso)}). Para seguir tendrías que cambiar ese tope a propósito: piénsalo antes.</div>` : ""}
        <div class="kpis">${kpi("Capital actual", soles(st.actual), `inicial ${soles(ESC.inicial)}`)}
          <div class="kpi"><div class="tit">Rentabilidad acumulada</div><div class="val" style="background:none;color:${st.actual >= ESC.inicial ? "var(--verde)" : "var(--rojo)"}">${ESC.inicial > 0 ? pp(st.actual / ESC.inicial - 1).replace(" pp", " %") : "–"}</div><div class="sub">${st.actual >= ESC.inicial ? "+" : "−"}${soles(Math.abs(st.actual - ESC.inicial))}</div></div>
          ${kpi("Días jugados", st.hechas.length, `${st.ganadas} ganadas · ${st.perdidas} perdidas`)}
          ${kpi("Aciertos", st.hechas.length ? pct(st.ganadas / st.hechas.length) : "–", st.cuotaMedia ? `cuota media ${num(st.cuotaMedia)} · necesitas ${pct(1 / st.cuotaMedia)} para no perder` : "aún sin apuestas resueltas")}</div>
        ${graficoEsc(st.serie)}</div>
      <div class="bloque"><h3>Mi capital y mis límites</h3><div class="form-linea">
        <label>Capital inicial (S/)<input id="esc-ini" type="number" min="0" step="1" value="${ESC.inicial || ""}"></label>
        <label>Por apuesta (% del capital)<input id="esc-pct" type="number" min="0.5" max="5" step="0.5" value="${ESC.pct}"></label>
        <label>Tope por apuesta (S/, 0 = sin tope)<input id="esc-tope" type="number" min="0" step="1" value="${ESC.tope}"></label>
        <label>Pausar si pierdo (% del inicial)<input id="esc-stop" type="number" min="5" max="90" step="5" value="${ESC.stop}"></label>
        <button class="boton" id="esc-guardar">Guardar</button></div>
        <p class="nota">Usa solo dinero que no necesites para tus gastos. El importe sugerido es un porcentaje fijo de tu capital actual: después de perder baja, nunca sube para recuperar. Máximo permitido: 5 % por apuesta.</p></div>
      <div class="bloque"><h3>Mi historial <small>${ESC.dias.length} apuestas</small></h3>
        ${ESC.dias.length ? `<table class="t"><tr><th>Fecha</th><th>Partido</th><th>Selección</th><th class="num">Cuota</th><th class="num">Importe</th><th>Resultado</th><th></th></tr>
          ${[...ESC.dias].sort((a, b) => b.fecha.localeCompare(a.fecha)).map(a => `<tr><td>${esc(a.fecha.slice(5))}</td><td>${esc(a.partido)}</td><td>${esc(a.sel)}</td><td class="num">${num(a.cuota)}</td><td class="num">${soles(a.monto)}</td>
            <td>${a.estado === "pendiente" ? ["ganada", "perdida", "devuelta"].map(e => `<button class="mini-btn" data-esc-res="${a.fecha}" data-e="${e}">${e}</button>`).join("") : `<span class="res-ap ${{ ganada: "gana", perdida: "pierde", devuelta: "devuelve" }[a.estado]}">${a.estado.toUpperCase()}</span> <span class="nota">${gananciaEsc(a) >= 0 ? "+" : "−"}${soles(Math.abs(gananciaEsc(a)))}</span>`}</td>
            <td class="num"><button class="x-btn" data-esc-borrar="${a.fecha}" title="Borrar">✕</button></td></tr>`).join("")}</table>
          <p class="nota">El resultado se anota solo cuando el partido termina; si no, puedes marcarlo tú.</p><div class="acciones"><button class="boton" id="esc-reiniciar">Reiniciar mi escalera</button></div>` : `<p class="nota">Aún no registras apuestas en tu escalera.</p>`}</div>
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
      <p class="nota"><b>Lectura honesta:</b> las probabilidades salen de las cuotas del mercado, así que en promedio la casa conserva su margen. La escalera ayuda a elegir mejor y a no arriesgar de más, pero no convierte las apuestas en un ingreso seguro: el capital puede bajar. Solo mayores de 18 años. Si apostar te causa estrés o deudas: Línea 113, opción 5 (MINSA).</p></div>`;

  // --- eventos
  cont.querySelectorAll("button[data-id]").forEach(b => b.onclick = () => abrirDetalle(b.dataset.id));
  const cuotaIn = $("#esc-cuota");
  if (cuotaIn) {
    const montoIn = $("#esc-monto"), btn = $("#esc-registrar"), out = $("#esc-veredicto");
    let sugerido = 0;
    cuotaIn.oninput = () => {
      const o = numero("#esc-cuota");
      if (!(o > 1)) { out.className = "nota"; out.textContent = "Escribe la cuota que te ofrece Betano."; btn.disabled = true; return; }
      const r = importeEsc(p, o, st);
      sugerido = r.monto; montoIn.value = r.monto ? r.monto.toFixed(1) : "";
      btn.disabled = !(r.monto > 0);
      out.className = `veredicto ${r.nivel}`;
      out.innerHTML = `${esc(r.texto)}${r.monto ? `<br>Importe sugerido: <b>${soles(r.monto)}</b> (${num(r.monto / st.actual * 100, 1)} % de tu capital) · ganancia neta si acierta: <b>${soles(r.monto * (o - 1))}</b> · retorno total: ${soles(r.monto * o)} · si falla pierdes ${soles(r.monto)}.` : ""}`;
    };
    btn.onclick = () => {
      const o = numero("#esc-cuota"), monto = numero("#esc-monto");
      if (!(o > 1) || !(monto > 0)) return toast("Escribe la cuota y el importe");
      if (monto > sugerido + 1e-9) return toast(`El importe no puede pasar del sugerido (${soles(sugerido)}): la escalera no sube apuestas`);
      ESC.dias.push({ fecha: hoy.fecha, id: p.id, cod: p.cod, partido: `${p.h} vs ${p.a}`, liga: p.lg, sel: p.txt, cuota: o, monto, tipo: p.tipo, estado: "pendiente" });
      guardarEsc(); pintarEscalera(); toast("Apuesta del día registrada en tu escalera");
    };
  }
  const dupIn = $("#dup-cuota");
  if (dupIn) dupIn.oninput = () => {
    const o = numero("#dup-cuota"), out = $("#dup-veredicto");
    if (!(o > 1)) { out.className = "nota"; out.textContent = "Escribe la cuota de Betano para saber si cumple el criterio."; return; }
    const r = importeEsc(dp, o, st);
    out.className = `veredicto ${r.nivel}`;
    out.innerHTML = r.nivel === "si" ? `Cumple el criterio: ${esc(r.texto)} Aun así falla cerca de ${Math.round((1 - dp.p) * 10)} de cada 10 veces. Importe máximo: <b>${soles(r.monto)}</b> (la cuarta parte de lo normal). Recuerda: una sola apuesta por día; si eliges esta, no hagas la otra.` : esc(r.texto);
  };
  $("#esc-guardar").onclick = () => {
    const lim = (v, a, b, d) => Math.min(b, Math.max(a, isFinite(v) ? v : d));
    Object.assign(ESC, { inicial: Math.max(0, numero("#esc-ini") || 0), pct: lim(numero("#esc-pct"), 0.5, 5, 2), tope: Math.max(0, numero("#esc-tope") || 0), stop: lim(numero("#esc-stop"), 5, 90, 30) });
    guardarEsc(); pintarEscalera(); toast("Capital y límites guardados");
  };
  cont.querySelectorAll("[data-esc-res]").forEach(b => b.onclick = () => { ESC.dias.find(a => a.fecha === b.dataset.escRes).estado = b.dataset.e; guardarEsc(); pintarEscalera(); });
  cont.querySelectorAll("[data-esc-borrar]").forEach(b => b.onclick = () => { if (confirm("¿Borrar esta apuesta de tu escalera?")) { ESC.dias = ESC.dias.filter(a => a.fecha !== b.dataset.escBorrar); guardarEsc(); pintarEscalera(); } });
  if ($("#esc-reiniciar")) $("#esc-reiniciar").onclick = () => { if (confirm("Se borrará todo tu historial de la escalera (el capital inicial y los límites se conservan). ¿Continuar?")) { ESC.dias = []; guardarEsc(); pintarEscalera(); } };
}
window.PF_vistas.escalera = pintarEscalera;
if (DATOS && UI.vista === "escalera") pintarEscalera();
