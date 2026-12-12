"""Escalera diaria: UNA sola apuesta recomendada por día, o ninguna.

Cómo funciona, en simple:
  1. Mira los partidos de HOY que aún no empiezan y descarta los que no dan garantías (filtro de seguridad).
  2. De cada partido que queda toma los mercados sencillos ya validados (doble oportunidad, goles, etc.) cuya
     cuota cae en el rango de la escalera (1,30 a 1,50).
  3. Se queda con UNA: la de mayor probabilidad prudente. Si ninguna pasa el filtro, el día queda sin apuesta:
     «HOY NO HAY UNA APUESTA RECOMENDABLE». No se fuerza nada.
  4. La elección del día queda fijada (no cambia con cada actualización) y, al terminar el partido, se anota
     sola si se ganó o se perdió. Así se va midiendo el resultado real de la regla.

No reinventa nada: usa las probabilidades, las 10 000 simulaciones, la clase de riesgo, las discrepancias, las
bajas y la necesidad en la tabla que ya calculan los demás módulos. Tampoco cambia ninguno de ellos.

Sobre las «duplicadoras» (cuota cerca de 2,00): no existe una duplicadora segura. Una cuota de 2,00 significa que
el mercado le da cerca de 47-50 % de acierto. Solo se propone como apuesta del día si la cuota real supera la
cuota mínima calculada (es decir, si de verdad paga más de lo que arriesga); eso ocurre muy pocas veces.

Las cuotas de Betano no se leen. Si ESPN publica la cuota de ese mercado se usa como referencia; si no, se estima
con la probabilidad y el margen habitual de la casa. La cuota real de Betano la escribe el usuario en la app.
"""
import collections
import datetime as dt
import json
import math
import os

from . import inteligencia

CUOTA_MIN, CUOTA_MAX = 1.30, 1.50          # rango de la escalera (pedido por el usuario)
DUP_MIN, DUP_MAX = 1.90, 2.30              # «duplicadora»
GRUPOS = {"1X2", "Doble oportunidad", "Empate no válido", "Goles", "Ambos marcan", "Goles por equipo", "Hándicap"}
P10_MIN = 0.58              # la estimación más baja de la probabilidad no puede caer de aquí
ANCHO_MAX = 0.22            # ancho máximo del intervalo (incertidumbre)
EVIDENCIA_MIN = 60          # calidad mínima de los datos (0-100)
MINUTOS_ANTES = 20          # no se recomienda un partido a punto de empezar
HORAS_CONFIRMA = 3          # la apuesta del día solo queda firme cuando faltan 3 horas o menos para el partido
MIN_FAMILIA = 100           # apuestas reales ya resueltas que necesita un tipo de mercado para poder elegirse
IRREGULAR = 2.3             # desviación de la diferencia de goles en sus últimos partidos
MARGEN_TIPICO = 0.06        # margen de la casa cuando no se conoce
STAKE_RETRO = 0.02          # 2 % del capital en la prueba histórica
DIAS_GUARDADOS = 180
MENSAJE_NO = "HOY NO HAY UNA APUESTA RECOMENDABLE"


def _t(iso):
    return dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))


def dia_local(iso_o_fecha):
    """Día del calendario del usuario (hora local de la máquina; en GitHub se fija America/Lima)."""
    t = _t(iso_o_fecha) if isinstance(iso_o_fecha, str) else iso_o_fecha
    return t.astimezone().date().isoformat()


def cuota_de(f, margen=MARGEN_TIPICO):
    """Cuota de referencia de un mercado → (cuota, es_real). Real = la publica ESPN; si no, se estima."""
    if f.get("cuota_casa"):
        return float(f["cuota_casa"]), True
    return round(f["justa"] / (1 + min(0.08, max(0.03, margen or MARGEN_TIPICO))), 2), False


def irregular(ctx_lado):
    """¿Rendimiento muy irregular? Mira cuánto varía su diferencia de goles en los últimos partidos."""
    d = [r["gf"] - r["gc"] for r in (ctx_lado or {}).get("ultimos") or []]
    if len(d) < 4:
        return False
    media = sum(d) / len(d)
    return math.sqrt(sum((x - media) ** 2 for x in d) / len(d)) >= IRREGULAR


# ------------------------------------------------------------------ respaldo con resultados reales

def familia(cod):
    """Tipo de mercado, para medir con resultados reales si cumple lo que promete."""
    if cod in ("1X", "X2"):
        return "Doble oportunidad (1X / X2)"
    if cod == "12":
        return "Sin empate (12)"
    if cod in ("1", "2"):
        return "Gana un equipo"
    if cod.startswith("DNB"):
        return "Empate no válido"
    if cod.startswith("AH"):
        return "Hándicap ±1,5"
    if cod.startswith("O"):
        return f"Más de {cod[1:].replace('.', ',')} goles"
    if cod.startswith("U"):
        return f"Menos de {cod[1:].replace('.', ',')} goles"
    if cod.startswith(("L_", "V_")):
        return "Goles de un equipo"
    if cod.startswith("BTTS"):
        return "Ambos marcan"
    return "Otros"


def respaldo(hist):
    """Por tipo de mercado: cuántas apuestas guardadas ya se resolvieron, cuánto acertaron y cuánto prometían.

    Corrección del 12/12/2026: la escalera elegía mercados que nunca se habían probado con resultados reales (sobre
    todo «sin empate»). Ahora un tipo de mercado solo se puede elegir si tiene al menos MIN_FAMILIA apuestas reales
    resueltas y su acierto no queda claramente por debajo de lo prometido (más de 2 errores estándar)."""
    acc = collections.defaultdict(lambda: [0, 0, 0.0])
    for v in hist.values():
        ap = v.get("apuesta") or {}
        if not v.get("res") or ap.get("base") != "mercado":
            continue
        for x in (ap.get("perfiles") or {}).values():
            if x.get("res") not in ("gana", "pierde") or not x.get("justa") or x.get("riesgo") == "alto":
                continue
            cuota = x.get("cuota_casa") or round(x["justa"] / (1 + MARGEN_TIPICO), 2)
            if 1.20 <= cuota <= 1.60:
                a = acc[familia(x["cod"])]
                a[0] += 1
                a[1] += x["res"] == "gana"
                a[2] += x["p"]
    out = {}
    for k, (n, g, sp) in acc.items():
        real, prometia = g / n, sp / n
        ee = math.sqrt(max(real * (1 - real), 1e-9) / n)
        out[k] = {"n": n, "real": round(real, 4), "prometia": round(prometia, 4),
                  "ok": bool(n >= MIN_FAMILIA and real - prometia >= -2 * ee)}
    return out


def medido(hist):
    """Lo que de verdad pasó con TODAS las apuestas guardadas cuya cuota cae en el rango de la escalera."""
    n = g = 0
    sp = sc = gan = 0.0
    for v in hist.values():
        ap = v.get("apuesta") or {}
        if not v.get("res") or ap.get("base") != "mercado":
            continue
        for x in (ap.get("perfiles") or {}).values():
            if x.get("res") not in ("gana", "pierde") or not x.get("justa"):
                continue
            cuota = x.get("cuota_casa") or round(x["justa"] / (1 + MARGEN_TIPICO), 2)
            if CUOTA_MIN <= cuota <= CUOTA_MAX:
                n += 1
                g += x["res"] == "gana"
                sp += x["p"]
                sc += cuota
                gan += (cuota - 1) if x["res"] == "gana" else -1
    if not n:
        return {"n": 0}
    return {"n": n, "acierto": round(g / n, 4), "prometia": round(sp / n, 4), "cuota_media": round(sc / n, 3),
            "necesario": round(n / sc, 4), "rendimiento": round(gan / n, 4)}


# ------------------------------------------------------------------ filtro de seguridad

def descartes_partido(m, abstener=()):
    """Motivos por los que un partido NO entra a la escalera (lista vacía = pasa el filtro)."""
    ap, intel, out = m.get("apuesta"), m.get("intel") or {}, []
    if not ap or ap.get("base") != "mercado":
        out.append("sin cuotas de referencia (sin ellas el modelo no supera a la referencia simple)")
    if (intel.get("veredicto") or {}).get("cod") != "condicional":
        out.append("el análisis del partido ya dice que no hay apuesta recomendable")
    if m.get("lg") in (abstener or ()):
        out.append("competición donde el modelo rinde mal")
    if (m.get("pred") or {}).get("conf") == "baja":
        out.append("información insuficiente de uno de los equipos")
    if any(s.get("nivel") == "rojo" for s in m.get("senales") or []):
        out.append("alerta roja en el partido (altitud, calor u otra)")
    for d in intel.get("discrepancias") or []:
        if d.get("tipo") == "modelo-mercado":
            out.append("el modelo y las cuotas se contradicen")
        elif d.get("tipo") == "cuotas" and "se alejan" in d.get("texto", ""):
            out.append("las cuotas se están moviendo en contra")
        elif d.get("tipo") == "alineacion":
            out.append("alineación con muchos cambios")
    return out


def descartes_mercado(m, f, p10_min=P10_MIN):
    """Motivos por los que un mercado concreto de un partido apto no sirve para la escalera."""
    out = []
    if f.get("grupo") not in GRUPOS:
        return ["mercado demasiado rebuscado"]
    if f.get("no_calibrado"):
        return ["mercado que no pasó la prueba con partidos pasados"]
    if f.get("p10", 0) < p10_min or f.get("p90", 1) - f.get("p10", 0) > ANCHO_MAX:
        out.append("probabilidad demasiado incierta")
    lado, _ = inteligencia.orientacion(f["cod"])
    if lado:
        claves = {c["id"] for c in ((m.get("intel") or {}).get("claves") or {}).get(lado) or []}
        dudas = [j["n"] for j in ((m.get("alineacion") or {}).get(lado) or {}).get("jugadores") or []
                 if j.get("posible_baja") and j.get("id") in claves]
        if dudas:
            out.append(f"jugador determinante en duda ({', '.join(dudas[:2])})")
        if irregular((m.get("ctx") or {}).get(lado)):
            out.append(f"rendimiento muy irregular de {m[lado]['n']}")
    return out


def _evidencia(m, f):
    riesgos = [x.get("riesgo") for x in ((m.get("apuesta") or {}).get("perfiles") or {}).values()]
    riesgo = "bajo" if "bajo" in riesgos or not riesgos else "medio" if "medio" in riesgos else "alto"
    return inteligencia.indice_evidencia(m, f, {"riesgo": riesgo})


def _ficha(m, f, cuota, real, evidencia, tipo):
    """Todo lo que la app muestra de la apuesta elegida (con su explicación)."""
    lado, goles = inteligencia.orientacion(f["cod"])
    otro = {"h": "a", "a": "h"}.get(lado)
    favor = (inteligencia.a_favor_lado(m, lado) if lado else []) + (inteligencia.a_favor_goles(m, goles, f["cod"]) if goles else [])
    contra = (inteligencia.a_favor_lado(m, otro) if otro else []) + \
             (inteligencia.a_favor_goles(m, "menos" if goles == "mas" else "mas", f["cod"]) if goles else [])
    intel, nec, al = m.get("intel") or {}, m.get("necesidad") or {}, m.get("alineacion") or {}
    riesgos = list(intel.get("riesgos") or [])
    if lado and (nec.get(lado) or {}).get("nivel") == "sin urgencia" and not (nec.get(lado) or {}).get("otra_liga"):
        contra.append(f"{m[lado]['n']} no se juega nada en la tabla")
    mer = m.get("mercado") or {}
    return {
        "tipo": tipo, "id": m["id"], "lg": m["lg"], "fecha": m["fecha"], "h": m["h"]["n"], "a": m["a"]["n"],
        "cod": f["cod"], "txt": f["txt"], "grupo": f.get("grupo"), "familia": familia(f["cod"]),
        "p": f["p"], "p10": f.get("p10"), "p90": f.get("p90"), "prud": f.get("prud", f["p"]),
        "justa": f["justa"], "minima": f.get("minima"), "alerta": f.get("alerta"),
        "cuota_ref": cuota, "cuota_real": real, "proveedor": mer.get("proveedor") if real else None,
        "evidencia": evidencia, "confianza": "alta" if evidencia >= 75 else "media",
        "favorables": favor[:5], "desfavorables": contra[:4], "riesgos": riesgos[:6],
        "datos": {"cuotas": mer.get("proveedor"), "alineacion": al.get("estado"), "conf": m["pred"].get("conf"),
                  "simulacion_estable": bool(((m.get("sim") or {}).get("estabilidad") or {}).get("estable")),
                  "noticias": sum(len(v) for v in (m.get("noticias") or {}).values())},
    }


def _candidatos(partidos, ahora, abstener, rango, p10_min=P10_MIN, validas=None):
    """Mercados aptos de los partidos de hoy cuya cuota cae en `rango`. Devuelve (candidatos, motivos de descarte).
    `validas` = respaldo(): si se pasa, solo entran los tipos de mercado con respaldo en resultados reales."""
    hoy = dia_local(ahora)
    limite = ahora + dt.timedelta(minutes=MINUTOS_ANTES)
    cands, motivos = [], collections.Counter()
    for m in partidos:
        if m.get("estado") != "pre" or dia_local(m["fecha"]) != hoy or _t(m["fecha"]) <= limite:
            continue
        mal = descartes_partido(m, abstener)
        if mal:
            motivos.update(mal[:1])
            continue
        margen = (m.get("mercado") or {}).get("margen")
        algun = False
        for f in m["apuesta"]["mercados"]:
            cuota, real = cuota_de(f, margen)
            if not rango[0] <= cuota <= rango[1] or f.get("grupo") not in GRUPOS:
                continue
            if validas is not None and not (validas.get(familia(f["cod"])) or {}).get("ok"):
                continue                       # tipo de mercado sin respaldo suficiente en los resultados reales
            mal = descartes_mercado(m, f, p10_min)
            evidencia = _evidencia(m, f)
            if not mal and evidencia < EVIDENCIA_MIN:
                mal = ["datos de calidad insuficiente"]
            if mal:
                motivos.update(mal[:1])
                continue
            algun = True
            # se prioriza la probabilidad central; un punto menos por cada aviso amarillo del partido.
            # (Antes se usaba la «probabilidad prudente», pero su intervalo es artificialmente estrecho en el mercado
            # «sin empate» y por eso salía elegido casi siempre: corregido el 12/12/2026.)
            avisos = sum(1 for s in m.get("senales") or [] if s.get("nivel") == "amarillo")
            puntos = f["p"] - 0.01 * min(avisos, 3) - (0.01 if m["pred"].get("conf") == "media" else 0)
            # si la apuesta depende de un equipo que ya no se juega nada en la tabla, pierde dos puntos (puede rotar)
            lado, _ = inteligencia.orientacion(f["cod"])
            nec = ((m.get("necesidad") or {}).get(lado) or {}) if lado else {}
            if nec.get("nivel") == "sin urgencia" and not nec.get("otra_liga"):
                puntos -= 0.02
            cands.append((round(puntos, 4), evidencia, -(f.get("p90", 1) - f.get("p10", 0)), m["id"], m, f, cuota, real))
        if not algun:
            motivos["ningún mercado sencillo en el rango de cuota"] += 1
    cands.sort(key=lambda c: c[:4], reverse=True)
    return cands, motivos


def elegir(partidos, ahora, abstener=(), validas=None, preferida=None):
    """La apuesta del día (una sola) o el aviso de que hoy no hay.
    `preferida` = (id del partido, código) de la elección provisional: si todavía pasa el filtro, se mantiene."""
    if preferida:
        cands, _ = _candidatos(partidos, ahora, abstener, (CUOTA_MIN, CUOTA_MAX), validas=validas)
        igual = next((c for c in cands if (c[3], c[5]["cod"]) == tuple(preferida)), None)
        if igual:
            _, ev, _, _, m, f, cuota, real = igual
            return {"estado": "apuesta", "pick": _ficha(m, f, cuota, real, ev, "escalera"), "candidatos": len(cands),
                    "partidos_aptos": len({c[3] for c in cands})}, None
    # duplicadora: solo desplaza a la apuesta normal si su cuota REAL supera la cuota mínima (tiene valor de verdad)
    dup, _ = _candidatos(partidos, ahora, abstener, (DUP_MIN, DUP_MAX), p10_min=0.38, validas=validas)
    dup = [c for c in dup if c[1] >= 70 and c[4]["pred"].get("conf") == "alta"]
    duplicadora = None
    if dup:
        _, ev, _, _, m, f, cuota, real = dup[0]
        cumple = bool(real and f.get("minima") and cuota >= f["minima"])
        duplicadora = dict(_ficha(m, f, cuota, real, ev, "duplicadora"), cumple=cumple)
        if cumple:
            return {"estado": "apuesta", "pick": duplicadora, "candidatos": len(dup)}, duplicadora
    cands, motivos = _candidatos(partidos, ahora, abstener, (CUOTA_MIN, CUOTA_MAX), validas=validas)
    if not cands:
        return {"estado": "sin_apuesta", "mensaje": MENSAJE_NO,
                "motivos": [f"{n} partido{'s' if n > 1 else ''}: {t}" for t, n in motivos.most_common(4)]
                or ["no quedan partidos de hoy por empezar"]}, duplicadora
    _, ev, _, _, m, f, cuota, real = cands[0]
    return {"estado": "apuesta", "pick": _ficha(m, f, cuota, real, ev, "escalera"), "candidatos": len(cands),
            "partidos_aptos": len({c[3] for c in cands})}, duplicadora


# ------------------------------------------------------------------ registro y resultados reales

def _resumen(dias):
    hechas = [d for d in dias.values() if d.get("res") in ("gana", "pierde")]
    if not hechas:
        return {"apuestas": 0}
    g = sum(d["res"] == "gana" for d in hechas)
    cuotas = [d["pick"]["cuota_ref"] for d in hechas]
    return {"apuestas": len(hechas), "ganadas": g, "perdidas": len(hechas) - g, "acierto": round(g / len(hechas), 4),
            "prob_media": round(sum(d["pick"]["p"] for d in hechas) / len(hechas), 4),
            "cuota_media": round(sum(cuotas) / len(cuotas), 3),
            "rendimiento": round(sum((d["pick"]["cuota_ref"] - 1) if d["res"] == "gana" else -1 for d in hechas) / len(hechas), 4),
            "dias_sin_apuesta": sum(1 for d in dias.values() if d.get("estado") == "sin_apuesta")}


def retro(hist):
    """Prueba histórica aproximada: ¿cómo le habría ido a esta regla con las apuestas ya guardadas?

    Usa las apuestas que el programa guardó ANTES de cada partido (una por tipo y partido), con datos fiables y cuota
    en el rango. Cada día se toma la de mayor probabilidad prudente. Es una aproximación: la cuota casi siempre es
    estimada y los umbrales se fijaron de antemano (no se ajustaron mirando estos resultados)."""
    por_dia = collections.defaultdict(list)
    for v in hist.values():
        ap = v.get("apuesta") or {}
        if not v.get("res") or ap.get("base") != "mercado":
            continue
        for x in (ap.get("perfiles") or {}).values():
            if x.get("res") not in ("gana", "pierde") or x.get("riesgo") != "bajo" or x.get("p_dev") or \
                    x.get("p10", 0) < P10_MIN or not x.get("justa"):
                continue
            cuota = x.get("cuota_casa") or round(x["justa"] / (1 + MARGEN_TIPICO), 2)
            if CUOTA_MIN <= cuota <= CUOTA_MAX:
                por_dia[dia_local(v["fecha"])].append((x.get("prud", x["p"]), x["p"], cuota, x["res"]))
    if len(por_dia) < 5:
        return {"dias": len(por_dia)}
    capital, serie, g, cuotas, probs, unidades = 100.0, [], 0, [], [], 0.0
    for dia in sorted(por_dia):
        _, p, cuota, res = max(por_dia[dia])
        importe = capital * STAKE_RETRO
        capital += importe * (cuota - 1) if res == "gana" else -importe
        unidades += (cuota - 1) if res == "gana" else -1
        g += res == "gana"
        cuotas.append(cuota)
        probs.append(p)
        serie.append(round(capital, 2))
    n = len(serie)
    cm = sum(cuotas) / n
    return {"dias": n, "desde": min(por_dia), "hasta": max(por_dia), "ganadas": g, "acierto": round(g / n, 4),
            "prob_media": round(sum(probs) / n, 4), "cuota_media": round(cm, 3), "acierto_necesario": round(1 / cm, 4),
            "rendimiento": round(unidades / n, 4), "capital_final": serie[-1], "serie": serie[-90:],
            "stake": STAKE_RETRO}


def actualizar(ruta, partidos, eventos_por_id, hist, ahora, marcador_90, liquidar, abstener=()):
    """Fija la apuesta de hoy (si aún no hay), anota resultados de días anteriores y devuelve lo que muestra la app."""
    try:
        with open(ruta, encoding="utf-8") as fh:
            reg = json.load(fh)
    except (OSError, ValueError):
        reg = {}
    dias = reg.setdefault("dias", {})
    # resultados reales de las apuestas ya elegidas
    for d in dias.values():
        pick = d.get("pick")
        if d.get("res") == "sin_liquidar" and d.get("marcador") == [0, 0]:
            d["res"] = liquidar(pick["cod"], 0, 0)          # un 0-0 final también era 0-0 a los 90 minutos
        if not pick or d.get("res"):
            continue
        e = eventos_por_id.get(pick["id"])
        if e and e.get("fin") and e["h"].get("g") is not None:
            m90 = marcador_90(e)
            if m90 is None and e["h"]["g"] == 0 and e["a"]["g"] == 0:
                m90 = (0, 0)                    # terminó 0-0 (aunque hubiera prórroga): a los 90' también iba 0-0
            d["res"] = liquidar(pick["cod"], *m90) if m90 is not None else "sin_liquidar"
            d["marcador"] = list(m90) if m90 is not None else [e["h"]["g"], e["a"]["g"]]
    hoy = dia_local(ahora)
    actual = dias.get(hoy)
    resp = respaldo(hist or {})
    validas = resp if sum(x["n"] for x in resp.values()) >= 300 else None      # con poco historial no hay con qué filtrar
    if actual and actual.get("estado") == "provisional" and \
            _t(actual["pick"]["fecha"]) <= ahora + dt.timedelta(minutes=MINUTOS_ANTES):
        actual["estado"] = "apuesta"            # el partido ya empieza y no hubo cómo revisarla: queda como la del día
        actual.pop("confirma", None)
    provisional = bool(actual and actual.get("estado") == "provisional" and actual["pick"].get("tipo") == "escalera")
    eleccion, duplicadora = elegir(partidos, ahora, abstener, validas,
                                   (actual["pick"]["id"], actual["pick"]["cod"]) if provisional else None)
    if actual is None or actual.get("estado") in ("sin_apuesta", "provisional"):
        # Mientras falten más de HORAS_CONFIRMA horas, la elección es PROVISIONAL: se vuelve a evaluar en cada
        # actualización y, si deja de cumplir el filtro, se cambia por la siguiente mejor o se queda sin apuesta.
        # Solo queda FIRME cerca del partido, cuando ya hay más información (cuotas, bajas, alineación).
        previa, cambio, dup_previa = (actual or {}).get("pick"), (actual or {}).get("cambio"), (actual or {}).get("duplicadora")
        actual = dias[hoy] = dict(eleccion, elegida=ahora.isoformat(timespec="seconds"))
        if cambio:
            actual["cambio"] = cambio
        if dup_previa and actual.get("pick", {}).get("tipo") != "duplicadora":
            actual["duplicadora"] = dup_previa
        if actual.get("pick"):
            inicio = _t(actual["pick"]["fecha"])
            if inicio - ahora > dt.timedelta(hours=HORAS_CONFIRMA):
                actual["estado"] = "provisional"
                actual["confirma"] = (inicio - dt.timedelta(hours=HORAS_CONFIRMA)).isoformat(timespec="seconds")
            if previa and (previa["id"], previa["cod"]) != (actual["pick"]["id"], actual["pick"]["cod"]):
                actual["cambio"] = f"antes era «{previa['txt']}» ({previa['h']} vs {previa['a']}): dejó de ser la mejor opción"
        elif previa:
            actual["cambio"] = f"se retiró «{previa['txt']}» ({previa['h']} vs {previa['a']}): dejó de cumplir el filtro"
    elif actual.get("pick") and not actual.get("res"):
        # la apuesta sigue fijada, pero se avisa si antes de empezar dejó de cumplir el filtro
        m = next((x for x in partidos if x["id"] == actual["pick"]["id"]), None)
        if m and m.get("estado") == "pre" and _t(m["fecha"]) > ahora:
            f = next((x for x in (m.get("apuesta") or {}).get("mercados", []) if x["cod"] == actual["pick"]["cod"]), None)
            mal = descartes_partido(m, abstener) + (descartes_mercado(m, f) if f else ["el mercado ya no está disponible"])
            if mal:
                actual["aviso"] = mal[0]
            else:
                actual.pop("aviso", None)
    if duplicadora and not actual.get("duplicadora") and actual.get("pick", {}).get("tipo") != "duplicadora":
        actual["duplicadora"] = duplicadora
    limite = (ahora - dt.timedelta(days=DIAS_GUARDADOS)).date().isoformat()
    for k in [k for k in dias if k < limite]:
        del dias[k]
    tmp = str(ruta) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(reg, fh, ensure_ascii=False)
    os.replace(tmp, ruta)
    return {
        "hoy": dict(actual, fecha=hoy),
        "dias": [dict(v, fecha=k) for k, v in sorted(dias.items(), reverse=True)][:60],
        "resumen": _resumen(dias), "retro": retro(hist or {}),
        "familias": [dict(v, nombre=k) for k, v in sorted(resp.items(), key=lambda t: -t[1]["n"])],
        "medido": medido(hist or {}),
        "reglas": {"cuota": [CUOTA_MIN, CUOTA_MAX], "duplicadora": [DUP_MIN, DUP_MAX], "p10_min": P10_MIN,
                   "evidencia_min": EVIDENCIA_MIN, "minutos_antes": MINUTOS_ANTES, "horas_confirma": HORAS_CONFIRMA,
                   "min_familia": MIN_FAMILIA},
    }
