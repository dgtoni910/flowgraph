# Flowgraph

Motor de automatizaciones por grafo: defines un flujo como nodos conectados, y
el motor decide en qué orden ejecutarlos, va pasando los datos de uno a otro y
devuelve la traza completa de lo que ocurrió.

**Editor visual en marcha:** [draxion.es/es/projects/flowgraph](https://draxion.es/es/projects/flowgraph)

## El problema

Automatizar un proceso interno suele acabar en un script que solo entiende quien
lo escribió. Cuando esa persona se va, el proceso se queda intocable: nadie sabe
qué pasa dentro ni se atreve a cambiarlo.

Un flujo dibujado se puede leer sin saber programar, y al ejecutarlo se ve por
dónde pasan los datos y cuántos sobreviven a cada paso.

## Uso

```bash
npm install
npm test

npx tsx src/cli.ts ejemplos/clasificar.json
```

```
01  Recogidas del día             5 elementos
02  Solo cargas grandes           3 de 5 pasan
03  Marcar prioritaria            3 elementos
04  Residuo peligroso             1 de 5 pasan
05  Requiere autorización         1 elementos
06  Al ERP                        4 entregados

Entregados: 4
Duración simulada: 590 ms
```

## Cómo está montado

```
src/motor/
  tipos.ts      vocabulario: nodos, aristas, flujo, traza
  grafo.ts      orden de ejecución, ciclos, validación
  ejecutar.ts   evaluación de condiciones y ejecución
src/cli.ts      ejecuta un flujo desde un fichero
```

El motor no depende de React ni de nada del navegador. Por eso el editor visual
de la web puede usar este mismo código en lugar de una reimplementación: la
animación que se ve ahí es esta traza, reproducida a cámara lenta.

### Tipos de nodo

| Nodo | Qué hace |
|---|---|
| `entrada` | Introduce datos en el flujo (JSON) |
| `filtro` | Deja pasar lo que cumple una condición |
| `transformar` | Añade o cambia un campo en cada elemento |
| `dividir` | Manda lo mismo por varias ramas |
| `unir` | Junta lo que llega por varias ramas |
| `retardo` | Espera (simulada, para ver el flujo) |
| `salida` | Entrega el resultado |

### Condiciones

```
kg > 100
ciudad = Valencia
tipo != peligroso
ciudad contiene valen
anidado.campo = si
```

## Decisiones

**El orden de ejecución desempata por posición en el lienzo.** Cuando dos nodos
podrían ejecutarse a la vez, va primero el que está más arriba, y a igualdad de
altura el de más a la izquierda. Sin ese desempate el mismo flujo se ejecutaría
en orden distinto entre ejecuciones y la animación saltaría sin sentido.

**La detección de ciclos es iterativa, no recursiva.** Hay un test que recorre
una cadena de 20.000 nodos; con recursión se desbordaría la pila, y morir por
desbordamiento es una forma pésima de decirle a alguien que su grafo está mal.

**El evaluador de condiciones es diminuto a propósito.** Entiende seis
comparadores y nada más. No es un lenguaje: evaluar expresiones arbitrarias
guardadas dentro de un flujo sería una vía para ejecutar código ajeno, y este
tipo de herramienta acaba ejecutando flujos que escribió otra persona.

**La ejecución devuelve una traza en lugar de ir mutando estado.** Eso permite
rebobinar una ejecución terminada y que un test compruebe el recorrido completo
en vez de perseguir tiempos. Hay un test que verifica que dos ejecuciones del
mismo flujo son idénticas.

**La validación devuelve todos los problemas, no el primero.** Un editor que te
enseña un fallo cada vez convierte arreglar un grafo en una tortura.

## Desarrollo

```bash
npm run verify   # typecheck + tests
```

45 tests sobre el motor.

## Licencia

MIT. Ver [LICENSE](LICENSE).
