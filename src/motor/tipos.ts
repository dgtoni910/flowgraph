/**
 * Core vocabulary of the flow engine.
 *
 * A flow is a directed graph of nodes joined by edges. Values travel along the
 * edges: a node runs once every one of its inputs has a value, and what it
 * returns becomes the value on each of its outgoing edges.
 */

export type IdNodo = string;
export type IdArista = string;

export type TipoNodo =
  | "entrada"
  | "filtro"
  | "transformar"
  | "dividir"
  | "unir"
  | "retardo"
  | "salida";

export type Nodo = {
  id: IdNodo;
  tipo: TipoNodo;
  etiqueta: string;
  /** Canvas position. The engine ignores it; only the editor cares. */
  x: number;
  y: number;
  /** Node-specific settings, e.g. the expression a filter evaluates. */
  config: Record<string, string | number | boolean>;
};

export type Arista = {
  id: IdArista;
  desde: IdNodo;
  hasta: IdNodo;
  /** Which output of the source node this edge leaves from. */
  salida?: string;
};

export type Flujo = {
  nodos: Nodo[];
  aristas: Arista[];
};

/** A single item flowing through the graph. */
export type Dato = Record<string, unknown>;

export type EstadoNodo = "pendiente" | "listo" | "ejecutando" | "hecho" | "omitido" | "error";

export type ResultadoNodo = {
  nodoId: IdNodo;
  estado: EstadoNodo;
  entrada: Dato[];
  salida: Dato[];
  mensaje?: string;
  /** Simulated milliseconds, so a run is reproducible rather than wall-clock. */
  duracion: number;
};

export type PasoEjecucion = {
  orden: number;
  nodoId: IdNodo;
  resultado: ResultadoNodo;
  /** Edges that carried data as a result of this step. */
  aristasActivas: IdArista[];
};

export class FlujoInvalidoError extends Error {
  constructor(
    mensaje: string,
    /** Nodes involved, so the editor can highlight exactly what is wrong. */
    public readonly nodos: IdNodo[] = []
  ) {
    super(mensaje);
    this.name = "FlujoInvalidoError";
  }
}
