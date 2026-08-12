/**
 * Runs a flow from a JSON file and prints the trace.
 *
 *   npx tsx src/cli.ts ejemplos/clasificar.json
 *
 * Exists so the repository is useful on its own, without the visual editor.
 */

import { readFileSync } from "node:fs";

import { ejecutar } from "./motor/ejecutar";
import { validar } from "./motor/grafo";
import { FlujoInvalidoError, type Flujo } from "./motor/tipos";

function main(argv: string[]): number {
  const ruta = argv[2];
  if (!ruta) {
    console.error("Uso: flowgraph <flujo.json>");
    return 2;
  }

  let flujo: Flujo;
  try {
    flujo = JSON.parse(readFileSync(ruta, "utf8")) as Flujo;
  } catch (error) {
    console.error(`No se pudo leer '${ruta}': ${(error as Error).message}`);
    return 2;
  }

  const problemas = validar(flujo);
  for (const p of problemas) {
    const marca = p.nivel === "error" ? "error" : "aviso";
    console.error(`  ${marca}: ${p.mensaje}`);
  }

  try {
    const run = ejecutar(flujo);
    console.log("");
    for (const paso of run.pasos) {
      const nodo = flujo.nodos.find((n) => n.id === paso.nodoId);
      const detalle = paso.resultado.mensaje ?? `${paso.resultado.salida.length} elementos`;
      console.log(
        `${String(paso.orden + 1).padStart(2, "0")}  ${(nodo?.etiqueta ?? paso.nodoId).padEnd(28)}  ${detalle}`
      );
    }
    console.log("");
    console.log(`Entregados: ${run.salidaFinal.length}`);
    console.log(`Duración simulada: ${run.duracionTotal} ms`);
    return run.hayError ? 1 : 0;
  } catch (error) {
    if (error instanceof FlujoInvalidoError) {
      console.error(`\nNo se puede ejecutar: ${error.message}`);
      return 1;
    }
    throw error;
  }
}

process.exit(main(process.argv));
