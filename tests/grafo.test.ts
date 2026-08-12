import { describe, expect, it } from "vitest";

import { detectarCiclos, ordenTopologico, validar } from "../src/motor/grafo";
import { FlujoInvalidoError, type Flujo, type Nodo } from "../src/motor/tipos";

function nodo(id: string, tipo: Nodo["tipo"] = "transformar", x = 0, y = 0): Nodo {
  return { id, tipo, etiqueta: id, x, y, config: {} };
}

function flujo(nodos: Nodo[], pares: [string, string][]): Flujo {
  return {
    nodos,
    aristas: pares.map(([desde, hasta]) => ({ id: `${desde}->${hasta}`, desde, hasta }))
  };
}

describe("orden topológico", () => {
  it("coloca cada nodo después de sus entradas", () => {
    const f = flujo(
      [nodo("a", "entrada"), nodo("b"), nodo("c"), nodo("d", "salida")],
      [
        ["a", "b"],
        ["a", "c"],
        ["b", "d"],
        ["c", "d"]
      ]
    );

    const orden = ordenTopologico(f);

    expect(orden.indexOf("a")).toBeLessThan(orden.indexOf("b"));
    expect(orden.indexOf("a")).toBeLessThan(orden.indexOf("c"));
    expect(orden.indexOf("b")).toBeLessThan(orden.indexOf("d"));
    expect(orden.indexOf("c")).toBeLessThan(orden.indexOf("d"));
  });

  it("desempata por posición en el lienzo, de arriba abajo", () => {
    // Same graph shape, but 'bajo' is drawn below 'alto'.
    const f = flujo(
      [nodo("raiz", "entrada", 0, 0), nodo("bajo", "transformar", 0, 200), nodo("alto", "transformar", 0, 50)],
      [
        ["raiz", "bajo"],
        ["raiz", "alto"]
      ]
    );

    expect(ordenTopologico(f)).toEqual(["raiz", "alto", "bajo"]);
  });

  it("el mismo flujo produce siempre el mismo orden", () => {
    const f = flujo(
      [nodo("a", "entrada", 0, 0), nodo("b", "transformar", 10, 10), nodo("c", "transformar", 20, 10)],
      [
        ["a", "b"],
        ["a", "c"]
      ]
    );

    const primero = ordenTopologico(f);
    for (let i = 0; i < 5; i++) expect(ordenTopologico(f)).toEqual(primero);
  });

  it("rechaza un ciclo explicando cuál es", () => {
    const f = flujo(
      [nodo("a", "entrada"), nodo("b"), nodo("c")],
      [
        ["a", "b"],
        ["b", "c"],
        ["c", "b"]
      ]
    );

    expect(() => ordenTopologico(f)).toThrow(FlujoInvalidoError);
    try {
      ordenTopologico(f);
    } catch (error) {
      const e = error as FlujoInvalidoError;
      expect(e.nodos).toContain("b");
      expect(e.nodos).toContain("c");
      expect(e.message).toContain("ciclo");
    }
  });
});

describe("detección de ciclos", () => {
  it("no ve ciclos donde no los hay", () => {
    const f = flujo([nodo("a", "entrada"), nodo("b")], [["a", "b"]]);
    expect(detectarCiclos(f)).toEqual([]);
  });

  it("encuentra un ciclo que no toca la raíz", () => {
    const f = flujo(
      [nodo("a", "entrada"), nodo("b"), nodo("c"), nodo("d")],
      [
        ["a", "b"],
        ["b", "c"],
        ["c", "d"],
        ["d", "b"]
      ]
    );

    const ciclos = detectarCiclos(f);
    expect(ciclos).toHaveLength(1);
    expect(ciclos[0]).toEqual(expect.arrayContaining(["b", "c", "d"]));
  });

  it("un rombo no es un ciclo", () => {
    const f = flujo(
      [nodo("a", "entrada"), nodo("b"), nodo("c"), nodo("d")],
      [
        ["a", "b"],
        ["a", "c"],
        ["b", "d"],
        ["c", "d"]
      ]
    );
    expect(detectarCiclos(f)).toEqual([]);
  });

  it("aguanta una cadena muy larga sin desbordar la pila", () => {
    // The walk is iterative on purpose; recursion would die around here.
    const n = 20_000;
    const nodos = Array.from({ length: n }, (_, i) => nodo(`n${i}`, i === 0 ? "entrada" : "transformar"));
    const pares: [string, string][] = Array.from({ length: n - 1 }, (_, i) => [`n${i}`, `n${i + 1}`]);

    expect(detectarCiclos(flujo(nodos, pares))).toEqual([]);
  });
});

describe("validación", () => {
  it("acepta un flujo correcto", () => {
    const f = flujo([nodo("a", "entrada"), nodo("b", "salida")], [["a", "b"]]);
    expect(validar(f).filter((p) => p.nivel === "error")).toEqual([]);
  });

  it("exige un nodo de entrada", () => {
    const f = flujo([nodo("a"), nodo("b", "salida")], [["a", "b"]]);
    expect(validar(f).some((p) => p.nivel === "error" && /entrada/.test(p.mensaje))).toBe(true);
  });

  it("avisa si no hay salida, pero deja ejecutar", () => {
    const f = flujo([nodo("a", "entrada"), nodo("b")], [["a", "b"]]);
    const problemas = validar(f);

    expect(problemas.some((p) => p.nivel === "aviso" && /salida/.test(p.mensaje))).toBe(true);
    expect(problemas.some((p) => p.nivel === "error")).toBe(false);
  });

  it("detecta una conexión a un nodo inexistente", () => {
    const f: Flujo = {
      nodos: [nodo("a", "entrada")],
      aristas: [{ id: "x", desde: "a", hasta: "fantasma" }]
    };
    expect(validar(f).some((p) => p.nivel === "error" && /inexistente/.test(p.mensaje))).toBe(true);
  });

  it("rechaza que un nodo se conecte consigo mismo", () => {
    const f = flujo([nodo("a", "entrada")], [["a", "a"]]);
    expect(validar(f).some((p) => /consigo mismo/.test(p.mensaje))).toBe(true);
  });

  it("avisa de un nodo huérfano que nunca se ejecutaría", () => {
    const f = flujo([nodo("a", "entrada"), nodo("suelto"), nodo("b", "salida")], [["a", "b"]]);
    expect(validar(f).some((p) => p.nivel === "aviso" && p.nodos.includes("suelto"))).toBe(true);
  });

  it("informa de todos los problemas a la vez, no solo del primero", () => {
    const f = flujo([nodo("a"), nodo("b")], [["a", "b"]]);
    expect(validar(f).length).toBeGreaterThan(1);
  });
});
