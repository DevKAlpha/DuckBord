# Agentes de IA

Claude Code, Codex, Gemini CLI y otros agentes con MCP pueden leer y gestionar tus tableros. El servidor está en [DuckBord_MCP](https://github.com/DevKAlpha/DuckBord_MCP), que [Terminal_Duck](https://github.com/DevKAlpha/Terminal_Duck) incluye y activa con un interruptor.

## Qué ves tú

- **La primera vez**, DuckBord pregunta si los agentes pueden usarlo. Se cambia en el menú **Archivo** (pulsa `Alt` para verlo).
- **Lo que cambia un agente** queda en la actividad de la tarjeta con su nombre.
- **Eliminar o archivar un tablero**: el agente solo puede pedirlo. Se guarda antes una copia completa y decides tú.
- **Lo que verán otras personas** (GitHub, Slack, invitados de un calendario): DuckBord te lo enseña antes de enviarlo.
- **Abrir en Terminal_Duck**: un botón en cada tarjeta. Abre el proyecto enlazado al tablero, o el que tiene su mismo repositorio de GitHub, con tu agente listo. En el escritorio sale si Terminal_Duck está instalado; en la web, si enlazaste ese navegador con los agentes.

## Comandos

Los agentes entienden estas órdenes con tus palabras («empieza la tarjeta 12») o desde su menú, si muestra los prompts de MCP:

| Comando                    | Qué hace                                                                       | Cambia el tablero |
| -------------------------- | ------------------------------------------------------------------------------ | ----------------- |
| `next`                     | Qué hay en curso, qué va tarde y qué conviene tomar                            | No                |
| `start-card [n]`           | Lee la tarjeta, la pone en curso y empieza a trabajar. Sin número, propone una | Sí                |
| `progress [nota]`          | Marca las subtareas hechas y comenta el avance                                 | Sí                |
| `finish-card [n]`          | Comprueba que está completa, comenta el resultado y la pasa a revisión         | Sí                |
| `new-card <texto>`         | Crea la tarjeta completa, si no hay una igual                                  | Sí                |
| `plan-to-cards <objetivo>` | Divide un plan en tarjetas                                                     | Cuando aceptas    |
| `find-todos`               | Busca los TODO y FIXME que no tienen tarjeta                                   | Cuando aceptas    |
| `sync-board`               | Compara el tablero con los últimos commits                                     | Cuando aceptas    |
| `handoff [n]`              | Deja en la tarjeta lo necesario para que otra sesión continúe                  | Sí                |
| `plan-sprint`              | Prepara el próximo sprint                                                      | Cuando aceptas    |
| `triage`                   | Pone prioridad y etiquetas a lo que llegó                                      | Cuando aceptas    |
| `network-change`           | Escribe una solicitud de cambio de red                                         | Sí                |
| `week-summary`             | Resume la semana                                                               | No                |

## Escritorio y web

|          | Escritorio                           | Web                                        |
| -------- | ------------------------------------ | ------------------------------------------ |
| Abierto  | No hace falta: se inicia sin ventana | En una pestaña                             |
| Permiso  | Una pregunta, la primera vez         | `duckbord web pair`, una vez por navegador |
| Conexión | Tubería local, sin puerto            | La página llama a `127.0.0.1:47824`        |

Probado con Chrome y Edge. Safari no permite que una página `https` se conecte con un programa del equipo.

## Dentro de Terminal_Duck

La pestaña «DuckBord» de su panel lateral muestra esta misma app, con los mismos tableros. No es una copia ni la versión web: Terminal_Duck pide cada archivo y cada dato a este DuckBord por la tubería de los agentes.

- Lo que cambias en una ventana se ve en la otra. Si las dos cambian el mismo tablero a la vez, se conservan los dos cambios.
- Las cuentas (GitHub, Slack, Google) se conectan en la ventana de DuckBord y no salen de ella. El panel le pide que publique.
- Eliminar un tablero desde el panel lo pregunta DuckBord en un diálogo del sistema.
- Si cierras la ventana con el panel abierto, DuckBord sigue sin ventana. Se cierra solo cuando nadie lo usa.

## Por dentro

Todo está en `apps/web/src/controllers/agents`:

| Archivo                                    | Qué hace                                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `tools.ts`, `whiteboard.ts`, `services.ts` | Las herramientas. Usan las acciones de los controladores, como los botones                               |
| `guides.ts`                                | Qué es cada plantilla, los comandos y lo que lee todo agente al conectarse                               |
| `catalog.json`                             | Lo que ve un agente. Lo escriben las pruebas: `npx vitest run --root apps/web src/controllers/agents -u` |
| `removal.ts`, `backup.ts`                  | La copia y la pregunta antes de eliminar                                                                 |
| `person.ts`                                | Las preguntas que solo contesta la persona                                                               |
| `webLink.ts`, `handshake.ts`               | El enlace del navegador con el servidor                                                                  |

`apps/desktop/src/agentDoor.ts` es la entrada en el escritorio. El panel de Terminal_Duck usa la misma: `panel.ts` contesta a su página, `panelPage.ts` es su `window.duckbord` y `views.ts` avisa a cada vista de lo que hizo la otra (en la web, `controllers/viewsController.ts`).

Al cambiar una herramienta, copia `catalog.json` a `catalog/` de DuckBord_MCP.
