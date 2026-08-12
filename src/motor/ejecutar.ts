import { buscarNodo, entrantes, ordenTopologico, salientes, validar } from "./grafo";
import type {
  Arista,
  Dato,
  Flujo,
  IdNodo,
  Nodo,
  PasoEjecucion,
  ResultadoNodo
} from "./tipos";
import { FlujoInvalidoError } from "./tipos";

/**
 * Execution.
 *
 * The run is produced as a list of steps rather than by mutating state as it
 * goes. That makes it replayable: the editor can scrub back and forth through a
 * finished run, and a test can assert on the whole trace instead of guessing at
 * timing.
 */

/** Reads `a.b.c` out of a record. Returns undefined rather than throwing. */
function leerRuta(dato: Dato, ruta: string): unknown {
  return ruta
    .split(".")
    .reduce<unknown>((actual, clave) => {
      if (actual === null || typeof actual !== "object") return undefined;
      return (actual as Record<string, unknown>)[clave];
    }, dato);
}

function comoNumero(valor: unknown): number | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (typeof valor === "string" && valor.trim() !== "") {
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const COMPARADORES = ["!=", ">=", "<=", "=", ">", "<", "contiene"] as const;
type Comparador = (typeof COMPARADORES)[number];

/**
 * Evaluates a condition like `cantidad > 100` or `estado = activo`.
 *
 * Deliberately tiny and non-programmable: this is a filter for business users,
 * not a scripting language, and evaluating arbitrary expressions from a saved
 * flow would be a way to run arbitrary code.
 */
export function evaluarCondicion(dato: Dato, condicion: string): boolean {
  const texto = condicion.trim();
  if (texto === "") return true;

  let comparador: Comparador | null = null;
  let corte = -1;
  for (const c of COMPARADORES) {
    const i = texto.indexOf(c);
    if (i > 0 && (corte === -1 || i < corte || (i === corte && c.length > (comparador?.length ?? 0)))) {
      comparador = c;
      corte = i;
    }
  }
  if (!comparador || corte === -1) return false;

  const campo = texto.slice(0, corte).trim();
  const esperado = texto.slice(corte + comparador.length).trim();
  const real = leerRuta(dato, campo);

  const nReal = comoNumero(real);
  const nEsperado = comoNumero(esperado);
  const ambosNumeros = nReal !== null && nEsperado !== null;

  switch (comparador) {
    case "=":
      return ambosNumeros ? nReal === nEsperado : String(real ?? "") === esperado;
    case "!=":
      return ambosNumeros ? nReal !== nEsperado : String(real ?? "") !== esperado;
    case ">":
      return ambosNumeros && nReal > nEsperado;
    case "<":
      return ambosNumeros && nReal < nEsperado;
    case ">=":
      return ambosNumeros && nReal >= nEsperado;
    case "<=":
      return ambosNumeros && nReal <= nEsperado;
    case "contiene":
      return String(real ?? "")
        .toLowerCase()
        .includes(esperado.toLowerCase());
  }
}

function ejecutarNodo(nodo: Nodo, entrada: Dato[]): Omit<ResultadoNodo, "nodoId"> {
  const base = { entrada, duracion: 0 };

  switch (nodo.tipo) {
    case "entrada": {
      const crudo = String(nodo.config.datos ?? "[]");
      try {
        const parseado: unknown = JSON.parse(crudo);
        const salida = Array.isArray(parseado) ? (parseado as Dato[]) : [parseado as Dato];
        return { ...base, estado: "hecho", salida, duracion: 120 };
      } catch {
        return {
          ...base,
          estado: "error",
          salida: [],
          mensaje: "Los datos de entrada no son JSON válido.",
          duracion: 40
        };
      }
    }

    case "filtro": {
      const condicion = String(nodo.config.condicion ?? "");
      const salida = entrada.filter((d) => evaluarCondicion(d, condicion));
      return {
        ...base,
        estado: "hecho",
        salida,
        mensaje: `${salida.length} de ${entrada.length} pasan`,
        duracion: 90
      };
    }

    case "transformar": {
      const campo = String(nodo.config.campo ?? "");
      const valor = String(nodo.config.valor ?? "");
      if (campo === "") {
        return { ...base, estado: "error", salida: [], mensaje: "Falta el campo a establecer.", duracion: 30 };
      }
      const salida = entrada.map((d) => ({ ...d, [campo]: valor }));
      return { ...base, estado: "hecho", salida, duracion: 110 };
    }

    case "dividir": {
      // Fans the same items out to every outgoing edge.
      return { ...base, estado: "hecho", salida: entrada, duracion: 60 };
    }

    case "unir": {
      return { ...base, estado: "hecho", salida: entrada, duracion: 80, mensaje: `${entrada.length} elementos` };
    }

    case "retardo": {
      const ms = Number(nodo.config.ms ?? 500);
      return { ...base, estado: "hecho", salida: entrada, duracion: Number.isFinite(ms) ? ms : 500 };
    }

    case "salida": {
      return { ...base, estado: "hecho", salida: entrada, duracion: 70, mensaje: `${entrada.length} entregados` };
    }
  }
}

export type Ejecucion = {
  pasos: PasoEjecucion[];
  /** Final value carried by each edge, for drawing the finished graph. */
  porArista: Record<string, Dato[]>;
  salidaFinal: Dato[];
  duracionTotal: number;
  hayError: boolean;
};

/**
 * Runs a flow to completion and returns the full trace.
 *
 * @throws FlujoInvalidoError when the graph cannot run — a cycle, a dangling
 * edge, a missing input node. Validation happens up front so a run never stops
 * half way through having already produced side effects.
 */
export function ejecutar(flujo: Flujo): Ejecucion {
  const errores = validar(flujo).filter((p) => p.nivel === "error");
  if (errores.length > 0) {
    throw new FlujoInvalidoError(errores[0].mensaje, errores[0].nodos);
  }

  const orden = ordenTopologico(flujo);
  const porArista: Record<string, Dato[]> = {};
  const pasos: PasoEjecucion[] = [];
  const omitidos = new Set<IdNodo>();
  let duracionTotal = 0;
  let hayError = false;

  for (const [indice, nodoId] of orden.entries()) {
    const nodo = buscarNodo(flujo, nodoId);
    const llegan: Arista[] = entrantes(flujo, nodoId);

    // A node whose every input was skipped never gets its turn either.
    const tieneFuenteViva =
      nodo.tipo === "entrada" || llegan.some((a) => !omitidos.has(a.desde));

    if (!tieneFuenteViva && llegan.length > 0) {
      omitidos.add(nodoId);
      pasos.push({
        orden: indice,
        nodoId,
        aristasActivas: [],
        resultado: {
          nodoId,
          estado: "omitido",
          entrada: [],
          salida: [],
          mensaje: "No le llegó nada",
          duracion: 0
        }
      });
      continue;
    }

    const entrada = llegan.flatMap((a) => porArista[a.id] ?? []);
    const parcial = ejecutarNodo(nodo, entrada);
    const resultado: ResultadoNodo = { nodoId, ...parcial };

    duracionTotal += resultado.duracion;
    if (resultado.estado === "error") hayError = true;

    const salen = salientes(flujo, nodoId);
    for (const arista of salen) porArista[arista.id] = resultado.salida;

    // Nothing came out, so downstream has nothing to do.
    if (resultado.salida.length === 0) omitidos.add(nodoId);

    pasos.push({
      orden: indice,
      nodoId,
      resultado,
      aristasActivas: resultado.salida.length > 0 ? salen.map((a) => a.id) : []
    });
  }

  const nodosSalida = flujo.nodos.filter((n) => n.tipo === "salida").map((n) => n.id);
  const salidaFinal = pasos
    .filter((p) => nodosSalida.includes(p.nodoId))
    .flatMap((p) => p.resultado.salida);

  return { pasos, porArista, salidaFinal, duracionTotal, hayError };
}
