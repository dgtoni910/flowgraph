import { FlujoInvalidoError, type Arista, type Flujo, type IdNodo, type Nodo } from "./tipos";

/**
 * Graph analysis: the part that decides whether a flow can run at all, and in
 * what order. Kept apart from execution so it can be run while the user is
 * still editing, to show mistakes before anything is executed.
 */

export function entrantes(flujo: Flujo, nodoId: IdNodo): Arista[] {
  return flujo.aristas.filter((a) => a.hasta === nodoId);
}

export function salientes(flujo: Flujo, nodoId: IdNodo): Arista[] {
  return flujo.aristas.filter((a) => a.desde === nodoId);
}

export function buscarNodo(flujo: Flujo, nodoId: IdNodo): Nodo {
  const nodo = flujo.nodos.find((n) => n.id === nodoId);
  if (!nodo) throw new FlujoInvalidoError(`No existe el nodo '${nodoId}'`, [nodoId]);
  return nodo;
}

/**
 * Every cycle in the graph, each returned as the list of nodes that form it.
 *
 * Uses an iterative depth-first walk with an explicit stack rather than
 * recursion: a flow pasted in from somewhere else can be arbitrarily deep, and
 * blowing the call stack is a poor way to report a bad graph.
 */
export function detectarCiclos(flujo: Flujo): IdNodo[][] {
  const EN_CURSO = 1;
  const HECHO = 2;
  const marcas = new Map<IdNodo, number>();
  const ciclos: IdNodo[][] = [];
  const camino: IdNodo[] = [];

  for (const inicio of flujo.nodos) {
    if (marcas.get(inicio.id)) continue;

    const pila: { nodo: IdNodo; vecinos: IdNodo[]; i: number }[] = [
      { nodo: inicio.id, vecinos: salientes(flujo, inicio.id).map((a) => a.hasta), i: 0 }
    ];
    marcas.set(inicio.id, EN_CURSO);
    camino.push(inicio.id);

    while (pila.length > 0) {
      const marco = pila[pila.length - 1];

      if (marco.i >= marco.vecinos.length) {
        marcas.set(marco.nodo, HECHO);
        camino.pop();
        pila.pop();
        continue;
      }

      const vecino = marco.vecinos[marco.i++];
      const marca = marcas.get(vecino);

      if (marca === EN_CURSO) {
        // Found a back edge: the cycle is the path from that node onwards.
        const desde = camino.indexOf(vecino);
        if (desde !== -1) ciclos.push(camino.slice(desde));
        continue;
      }
      if (marca === HECHO) continue;

      marcas.set(vecino, EN_CURSO);
      camino.push(vecino);
      pila.push({ nodo: vecino, vecinos: salientes(flujo, vecino).map((a) => a.hasta), i: 0 });
    }
  }

  return ciclos;
}

/**
 * Nodes in an order where every node comes after all of its inputs (Kahn's
 * algorithm). Ties are broken by canvas position — top to bottom, then left to
 * right — so the same flow always executes in the same visible order instead of
 * jumping around unpredictably between runs.
 */
export function ordenTopologico(flujo: Flujo): IdNodo[] {
  const ciclos = detectarCiclos(flujo);
  if (ciclos.length > 0) {
    throw new FlujoInvalidoError(
      `El flujo tiene un ciclo: ${ciclos[0].join(" → ")} → ${ciclos[0][0]}. ` +
        "Un flujo tiene que avanzar; si vuelve sobre sí mismo no hay forma de saber cuándo parar.",
      ciclos[0]
    );
  }

  const grado = new Map<IdNodo, number>();
  for (const nodo of flujo.nodos) grado.set(nodo.id, entrantes(flujo, nodo.id).length);

  const porPosicion = (a: IdNodo, b: IdNodo) => {
    const na = buscarNodo(flujo, a);
    const nb = buscarNodo(flujo, b);
    return na.y - nb.y || na.x - nb.x || na.id.localeCompare(nb.id);
  };

  const disponibles = flujo.nodos
    .filter((n) => grado.get(n.id) === 0)
    .map((n) => n.id)
    .sort(porPosicion);

  const orden: IdNodo[] = [];

  while (disponibles.length > 0) {
    const actual = disponibles.shift()!;
    orden.push(actual);

    for (const arista of salientes(flujo, actual)) {
      const restante = (grado.get(arista.hasta) ?? 0) - 1;
      grado.set(arista.hasta, restante);
      if (restante === 0) {
        disponibles.push(arista.hasta);
        disponibles.sort(porPosicion);
      }
    }
  }

  if (orden.length !== flujo.nodos.length) {
    const atascados = flujo.nodos.filter((n) => !orden.includes(n.id)).map((n) => n.id);
    throw new FlujoInvalidoError("Hay nodos que nunca podrían ejecutarse.", atascados);
  }

  return orden;
}

export type Problema = { nivel: "error" | "aviso"; mensaje: string; nodos: IdNodo[] };

/**
 * Everything wrong with a flow, rather than just the first thing. An editor
 * that reports one problem at a time turns fixing a graph into a slog.
 */
export function validar(flujo: Flujo): Problema[] {
  const problemas: Problema[] = [];

  const ids = new Set<IdNodo>();
  for (const nodo of flujo.nodos) {
    if (ids.has(nodo.id)) {
      problemas.push({ nivel: "error", mensaje: `Id de nodo repetido: '${nodo.id}'`, nodos: [nodo.id] });
    }
    ids.add(nodo.id);
  }

  for (const arista of flujo.aristas) {
    if (!ids.has(arista.desde) || !ids.has(arista.hasta)) {
      problemas.push({
        nivel: "error",
        mensaje: "Hay una conexión que apunta a un nodo inexistente.",
        nodos: [arista.desde, arista.hasta]
      });
    }
    if (arista.desde === arista.hasta) {
      problemas.push({
        nivel: "error",
        mensaje: "Un nodo no puede conectarse consigo mismo.",
        nodos: [arista.desde]
      });
    }
  }

  for (const ciclo of detectarCiclos(flujo)) {
    problemas.push({
      nivel: "error",
      mensaje: `Ciclo: ${ciclo.join(" → ")} → ${ciclo[0]}`,
      nodos: ciclo
    });
  }

  const entradas = flujo.nodos.filter((n) => n.tipo === "entrada");
  if (entradas.length === 0) {
    problemas.push({ nivel: "error", mensaje: "El flujo no tiene ningún nodo de entrada.", nodos: [] });
  }

  if (!flujo.nodos.some((n) => n.tipo === "salida")) {
    problemas.push({
      nivel: "aviso",
      mensaje: "No hay nodo de salida: el flujo se ejecutará pero no entregará el resultado a ningún sitio.",
      nodos: []
    });
  }

  for (const nodo of flujo.nodos) {
    if (nodo.tipo !== "entrada" && entrantes(flujo, nodo.id).length === 0) {
      problemas.push({
        nivel: "aviso",
        mensaje: `'${nodo.etiqueta}' no recibe nada, así que nunca se ejecutará.`,
        nodos: [nodo.id]
      });
    }
  }

  return problemas;
}

export function esEjecutable(flujo: Flujo): boolean {
  return !validar(flujo).some((p) => p.nivel === "error");
}
