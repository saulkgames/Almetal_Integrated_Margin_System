---
description: Sincroniza README.md, AGENTS.md y TESTS.md con el código y revisa la alineación entre documentos sin tocar código
agent: build
---
1. Inspecciona `src/FileCabinet/SuiteScripts/` y `src/Objects/`. Agrega IDs u objetos nuevos al catálogo de `README.md` §5 y a la referencia de scripts de §4. En `AGENTS.md` actualiza solo el ruteo (§3), gotchas (§6) e issues conocidos (§7) si cambiaron.
2. Ejecuta la revisión de alineación de `README.md` §1.2 y reporta cada diferencia antes de corregirla:
   - `project.json` `defaultAuthId` = Auth ID en README §7, AGENTS §2 y el propósito de TESTS.
   - Toda ruta del repositorio citada entre backticks en README, AGENTS y TESTS existe (se exceptúan globs, módulos `N/*` y rutas relativas de `define`).
   - Cada iniciativa tiene el mismo estado en README §9, la tabla de planes de TESTS y el bloque `Control` de su carpeta en `planes/`.
   - Cada objeto de `src/Objects/Scripts/` aparece en README §5.1 y cada `.js` de `sistema_margenes/` en README §1 o §4.
   - No hay archivos `.md` dentro de `src/`.
   - `planes/` cumple la política de README §1.1 (carpetas por iniciativa, nombres, índice con `Control`, estados permitidos).
3. Corrige el documento que no es dueño del dato (README §1.2); si el dueño es el que está mal o no queda claro, pregunta al usuario.
4. Mantén `AGENTS.md` por debajo de 150 líneas y los tres archivos en inglés. No modifiques código ni planes cerrados.
