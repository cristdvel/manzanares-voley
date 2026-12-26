/**
 * Descarga de la API pública de la RFEVB (la que usa esvoley.es) los partidos,
 * resultados y clasificaciones de los equipos del club en las Copas de España y
 * escribe src/data/copa-espana.json. Se ejecuta desde
 * .github/workflows/copa-espana.yml.
 *
 * Los cruces (puestos, eliminatorias) aparecen con el nombre del club cuando la
 * Federación los asigna, así que se recorren todas las fases en cada pasada.
 *
 * Uso: node scripts/fetch-copa.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://intranet.esvoley.es/api/";
const OUT = join(ROOT, "src/data/copa-espana.json");
const CFG = join(ROOT, "src/data/equipos-copa.json");

async function api(path, intentos = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(API + path, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
      const json = await res.json();
      if (json?.Error?.HasError) throw new Error(`${path} → ${json.Error.Message}`);
      return json.content;
    } catch (e) {
      if (i >= intentos) throw e;
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}

const esClub = (nombre) => /manzanares/i.test(nombre || "");
const letraDe = (nombre) => /manzanares\s+voley\s+([ABC])\b/i.exec(nombre || "")?.[1]?.toUpperCase() ?? "";

/** La Federación escribe casi todo en mayúsculas; aquí solo las iniciales y las siglas. */
const SIGLAS = /\b(cv|cd|ad|cb|sd|ce|cn|rgc|cev|dsv|uam|ies|fc|e\.s)\b/gi;
const titleCase = (s) =>
  (s || "")
    .toLowerCase()
    .replace(/(^|[\s\-.,(/'’])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
    .replace(SIGLAS, (x) => x.toUpperCase())
    .replace(/\bUva\b/g, "UVa")
    .replace(/\b(De|Del|Y)\b/g, (x) => x.toLowerCase())
    .replace(/\s+/g, " ")
    .trim();

/** Quita la categoría que la Federación añade al final del nombre del equipo. */
const limpiar = (nombre) =>
  titleCase(
    (nombre || "Por decidir").replace(
      /\s+(benjam[ií]n|alev[ií]n|infantil|cadete|juvenil|junior|s[eé]nior|veteranos?)\s+(femenino|masculino|femen[ií]|mascul[ií])\s*$/i,
      "",
    ),
  );

function aPartido(p, fase, grupo) {
  const sl = Number(p.resultadoLocal) || 0;
  const sv = Number(p.resultadoVisitante) || 0;
  // La Federación puede tardar en marcar "finalizado": con 3 sets ya está acabado.
  const jugado = !!p.estaFinalizado || Math.max(sl, sv) >= 3;
  const parciales = [1, 2, 3, 4, 5]
    .map((i) => [Number(p[`set${i}Local`]) || 0, Number(p[`set${i}Visitante`]) || 0])
    .filter(([a, b]) => a + b > 0)
    .map(([a, b]) => `${a}-${b}`);
  return {
    id: p.id,
    // Hora local de la sede, guardada como UTC igual que el resto de calendarios.
    fechaHora: p.fechaHora ? `${p.fechaHora.slice(0, 19)}.000Z` : null,
    local: limpiar(p.equipoLocal),
    visitante: limpiar(p.equipoVisitante),
    esLocal: esClub(p.equipoLocal),
    pabellon: p.pabellon ? titleCase(p.pabellon) : null,
    pista: p.pista || null,
    fase,
    grupo,
    aplazado: !!p.estaAplazado,
    jugado,
    enJuego: !jugado && (sl + sv > 0 || parciales.length > 0),
    setsLocal: sl,
    setsVisitante: sv,
    parciales: parciales.join(", "),
  };
}

async function main() {
  const cfg = JSON.parse(await readFile(CFG, "utf8"));
  const sedes = [];
  for (const sede of cfg.sedes) {
    const agrupacion = await api(`agrupacionesweb/getAgrupacion?agrupacionId=${sede.agrupacionId}`);
    // Si la Federación reutiliza los identificadores en otra edición, no se pisa nada.
    if (!/copa de españa 2026/i.test(agrupacion.nombre)) throw new Error(`La sede ${sede.nombre} ya no es la de 2026 (${agrupacion.nombre}).`);
    const propios = cfg.equipos.filter((e) => e.sede === sede.id);
    const equipos = propios.map((e) => ({ id: e.id, nombre: e.nombre, division: null, partidos: [], clasificaciones: [] }));

    for (const comp of agrupacion.competiciones) {
      const deEstaCategoria = propios.filter((e) => e.categoria === comp.nombre);
      if (deEstaCategoria.length === 0) continue;
      for (const div of comp.divisiones) {
        const datos = await api(`encuentros/getFasesGruposPartidos?competicionFinal_Id=${div.competicionFinalId}`);
        for (const fase of datos?.fases || []) {
          for (const grupo of fase.grupos || []) {
            for (const e of deEstaCategoria) {
              const equipo = equipos.find((x) => x.id === e.id);
              const esEste = (n) => esClub(n) && letraDe(n) === e.letra;
              const partidos = (grupo.partidos || []).filter((p) => esEste(p.equipoLocal) || esEste(p.equipoVisitante));
              const tabla = grupo.Clasificacion || [];
              const enTabla = tabla.some((t) => esEste(t.nombre));
              if (partidos.length === 0 && !enTabla) continue;
              equipo.division = div.nombre;
              for (const p of partidos) {
                const partido = aPartido(p, fase.nombre.trim(), grupo.nombre.trim());
                partido.esLocal = esEste(p.equipoLocal);
                equipo.partidos.push(partido);
              }
              if (enTabla) {
                equipo.clasificaciones.push({
                  fase: fase.nombre.trim(),
                  grupo: grupo.nombre.trim(),
                  filas: [...tabla]
                    .sort((a, b) => a.Posicion - b.Posicion)
                    .map((t) => ({
                      pos: t.Posicion,
                      equipo: limpiar(t.nombre),
                      esManzanares: esEste(t.nombre),
                      pts: t.Puntos,
                      pj: t.PartidosJugados,
                      setsFavor: t.SetsAFavor,
                      setsContra: t.SetsEnContra,
                    })),
                });
              }
            }
          }
        }
      }
    }
    for (const e of equipos) {
      e.partidos.sort((a, b) => (a.fechaHora || "9").localeCompare(b.fechaHora || "9"));
      console.log(`· ${sede.nombre} · ${e.nombre}: ${e.partidos.length} partidos`);
    }
    sedes.push({ id: sede.id, nombre: sede.nombre, equipos });
  }

  const data = { actualizado: new Date().toISOString(), sedes };
  const sinFecha = (o) => JSON.stringify({ ...o, actualizado: null });
  let previo = null;
  try {
    previo = JSON.parse(await readFile(OUT, "utf8"));
  } catch {
    /* primera ejecución */
  }
  if (previo && sinFecha(previo) === sinFecha(data)) {
    console.log("= Sin cambios en la Copa de España; no se reescribe.");
    return;
  }
  await writeFile(OUT, JSON.stringify(data, null, 2) + "\n");
  console.log(`✓ ${OUT}`);
}

// Si la API falla se conserva el fichero anterior.
main().catch((e) => {
  console.error("✗ No se pudo actualizar la Copa de España:", e.message);
  process.exit(1);
});
