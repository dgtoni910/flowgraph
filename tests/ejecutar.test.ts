import { describe, expect, it } from "vitest";

import { ejecutar, evaluarCondicion } from "../src/motor/ejecutar";
import { FlujoInvalidoError, type Flujo, type Nodo } from "../src/motor/tipos";

function nodo(
  id: string,
  tipo: Nodo["tipo"],
  config: Nodo["config"] = {},
  y = 0
): Nodo {
  return { id, tipo, etiqueta: id, x: 0, y, config };
}

function flujo(nodos: Nodo[], pares: [string, string][]): Flujo {
  return {
    nodos,
    aristas: pares.map(([desde, hasta]) => ({ id: `${desde}->${hasta}`, desde, hasta }))
  };
}

const TRES = JSON.stringify([
  { id: 1, ciudad: "Valencia", cantidad: 150 },
  { id: 2, ciudad: "Aldaia", cantidad: 80 },
  { id: 3, ciudad: "Valencia", cantidad: 220 }
]);

describe("evaluarCondicion", () => {
  const dato = { ciudad: "Valencia", cantidad: 150, activo: true, anidado: { campo: "si" } };

  it.each([
    ["cantidad > 100", true],
    ["cantidad > 200", false],
    ["cantidad >= 150", true],
    ["cantidad < 100", false],
    ["cantidad <= 150", true],
    ["cantidad = 150", true],
    ["cantidad != 150", false],
    ["ciudad = Valencia", true],
    ["ciudad = Aldaia", false],
    ["ciudad != Aldaia", true],
    ["ciudad contiene valen", true],
    ["ciudad contiene madrid", false],
    ["anidado.campo = si", true]
  ])("%s → %s", (condicion, esperado) => {
    expect(evaluarCondicion(dato, condicion)).toBe(esperado);
  });

  it("una condición vacía deja pasar todo", () => {
    expect(evaluarCondicion(dato, "   ")).toBe(true);
  });

  it("una condición sin comparador no deja pasar nada", () => {
    expect(evaluarCondicion(dato, "cantidad")).toBe(false);
  });

  it("un campo que no existe no revienta", () => {
    expect(evaluarCondicion(dato, "inexistente = algo")).toBe(false);
    expect(evaluarCondicion(dato, "muy.profundo.inexistente = algo")).toBe(false);
  });

  it("comparar números como texto no cuela", () => {
    // "9" > "100" seria cierto comparando cadenas; comparando numeros no.
    expect(evaluarCondicion({ n: 9 }, "n > 100")).toBe(false);
  });
});

describe("ejecutar", () => {
  it("recorre el flujo completo y entrega el resultado", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }, 0),
        nodo("filtro", "filtro", { condicion: "cantidad > 100" }, 100),
        nodo("salida", "salida", {}, 200)
      ],
      [
        ["entrada", "filtro"],
        ["filtro", "salida"]
      ]
    );

    const run = ejecutar(f);

    expect(run.hayError).toBe(false);
    expect(run.salidaFinal).toHaveLength(2);
    expect(run.salidaFinal.map((d) => d.id)).toEqual([1, 3]);
    expect(run.pasos.map((p) => p.nodoId)).toEqual(["entrada", "filtro", "salida"]);
  });

  it("el filtro cuenta cuántos pasan", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }),
        nodo("filtro", "filtro", { condicion: "ciudad = Valencia" }, 100)
      ],
      [["entrada", "filtro"]]
    );

    const paso = ejecutar(f).pasos.find((p) => p.nodoId === "filtro")!;
    expect(paso.resultado.mensaje).toBe("2 de 3 pasan");
  });

  it("transformar añade el campo a cada elemento", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }),
        nodo("marcar", "transformar", { campo: "estado", valor: "revisado" }, 100)
      ],
      [["entrada", "marcar"]]
    );

    const salida = ejecutar(f).pasos.find((p) => p.nodoId === "marcar")!.resultado.salida;
    expect(salida.every((d) => d.estado === "revisado")).toBe(true);
    expect(salida).toHaveLength(3);
  });

  it("si un filtro no deja pasar nada, lo de después se omite", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }),
        nodo("filtro", "filtro", { condicion: "cantidad > 9999" }, 100),
        nodo("salida", "salida", {}, 200)
      ],
      [
        ["entrada", "filtro"],
        ["filtro", "salida"]
      ]
    );

    const run = ejecutar(f);
    const salida = run.pasos.find((p) => p.nodoId === "salida")!;

    expect(salida.resultado.estado).toBe("omitido");
    expect(run.salidaFinal).toEqual([]);
  });

  it("dividir reparte los mismos datos a todas las ramas", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }),
        nodo("div", "dividir", {}, 100),
        nodo("ramaA", "salida", {}, 200),
        nodo("ramaB", "salida", {}, 210)
      ],
      [
        ["entrada", "div"],
        ["div", "ramaA"],
        ["div", "ramaB"]
      ]
    );

    const run = ejecutar(f);
    expect(run.porArista["div->ramaA"]).toHaveLength(3);
    expect(run.porArista["div->ramaB"]).toHaveLength(3);
    expect(run.salidaFinal).toHaveLength(6);
  });

  it("unir junta lo que llega por varias ramas", () => {
    const f = flujo(
      [
        nodo("a", "entrada", { datos: JSON.stringify([{ n: 1 }]) }, 0),
        nodo("b", "entrada", { datos: JSON.stringify([{ n: 2 }, { n: 3 }]) }, 10),
        nodo("union", "unir", {}, 100),
        nodo("salida", "salida", {}, 200)
      ],
      [
        ["a", "union"],
        ["b", "union"],
        ["union", "salida"]
      ]
    );

    const run = ejecutar(f);
    expect(run.salidaFinal).toHaveLength(3);
    expect(run.pasos.find((p) => p.nodoId === "union")!.resultado.mensaje).toBe("3 elementos");
  });

  it("un JSON de entrada mal formado da error sin tumbar la ejecución", () => {
    const f = flujo(
      [nodo("entrada", "entrada", { datos: "{esto no es json" }), nodo("salida", "salida", {}, 100)],
      [["entrada", "salida"]]
    );

    const run = ejecutar(f);
    expect(run.hayError).toBe(true);
    expect(run.pasos[0].resultado.estado).toBe("error");
    expect(run.pasos[0].resultado.mensaje).toMatch(/JSON/);
  });

  it("transformar sin campo configurado avisa en vez de corromper los datos", () => {
    const f = flujo(
      [nodo("entrada", "entrada", { datos: TRES }), nodo("t", "transformar", {}, 100)],
      [["entrada", "t"]]
    );

    const paso = ejecutar(f).pasos.find((p) => p.nodoId === "t")!;
    expect(paso.resultado.estado).toBe("error");
    expect(paso.resultado.salida).toEqual([]);
  });

  it("marca qué conexiones llevaron datos", () => {
    const f = flujo(
      [nodo("entrada", "entrada", { datos: TRES }), nodo("salida", "salida", {}, 100)],
      [["entrada", "salida"]]
    );

    expect(ejecutar(f).pasos[0].aristasActivas).toEqual(["entrada->salida"]);
  });

  it("una conexión que no llevó nada no se marca como activa", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }),
        nodo("filtro", "filtro", { condicion: "cantidad > 9999" }, 100),
        nodo("salida", "salida", {}, 200)
      ],
      [
        ["entrada", "filtro"],
        ["filtro", "salida"]
      ]
    );

    const paso = ejecutar(f).pasos.find((p) => p.nodoId === "filtro")!;
    expect(paso.aristasActivas).toEqual([]);
  });

  it("suma la duración de todos los pasos", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }),
        nodo("espera", "retardo", { ms: 1000 }, 100),
        nodo("salida", "salida", {}, 200)
      ],
      [
        ["entrada", "espera"],
        ["espera", "salida"]
      ]
    );

    // 120 (entrada) + 1000 (retardo) + 70 (salida)
    expect(ejecutar(f).duracionTotal).toBe(1190);
  });

  it("se niega a ejecutar un flujo con ciclo", () => {
    const f = flujo(
      [nodo("entrada", "entrada", { datos: TRES }), nodo("a", "transformar", {}, 100), nodo("b", "transformar", {}, 200)],
      [
        ["entrada", "a"],
        ["a", "b"],
        ["b", "a"]
      ]
    );

    expect(() => ejecutar(f)).toThrow(FlujoInvalidoError);
  });

  it("la misma ejecución es reproducible", () => {
    const f = flujo(
      [
        nodo("entrada", "entrada", { datos: TRES }),
        nodo("filtro", "filtro", { condicion: "cantidad > 100" }, 100),
        nodo("salida", "salida", {}, 200)
      ],
      [
        ["entrada", "filtro"],
        ["filtro", "salida"]
      ]
    );

    expect(JSON.stringify(ejecutar(f))).toBe(JSON.stringify(ejecutar(f)));
  });
});
