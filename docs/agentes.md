# Agentes de IA

Claude Code, Codex, Gemini CLI y otros agentes con MCP pueden leer y gestionar tus tableros. El servidor está en [DuckBord_MCP](https://github.com/DevKAlpha/DuckBord_MCP), que [Terminal_Duck](https://github.com/DevKAlpha/Terminal_Duck) incluye y activa con un interruptor.

## Qué ves tú

- **La primera vez**, DuckBord pregunta si los agentes pueden usarlo. Se cambia en el menú **Archivo** (pulsa `Alt` para verlo).
- **Lo que cambia un agente** queda en la actividad de la tarjeta con su nombre.
- **Eliminar o archivar un tablero**: el agente solo puede pedirlo. Se guarda antes una copia completa y decides tú.
- **Lo que verán otras personas** (GitHub, Slack, invitados de un calendario): DuckBord te lo enseña antes de enviarlo.
- **Abrir en Terminal_Duck**: un botón en cada tarjeta. Abre el proyecto enlazado al tablero, o el que tiene su mismo repositorio de GitHub, con tu agente listo. En el escritorio sale si Terminal_Duck está instalado; en la web, si enlazaste ese navegador con los agentes.

## Escritorio y web

|          | Escritorio                           | Web                                        |
| -------- | ------------------------------------ | ------------------------------------------ |
| Abierto  | No hace falta: se inicia sin ventana | En una pestaña                             |
| Permiso  | Una pregunta, la primera vez         | `duckbord web pair`, una vez por navegador |
| Conexión | Tubería local, sin puerto            | La página llama a `127.0.0.1:47824`        |

Probado con Chrome y Edge. Safari no permite que una página `https` se conecte con un programa del equipo.

## Por dentro

Todo está en `apps/web/src/controllers/agents`:

| Archivo                                    | Qué hace                                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `tools.ts`, `whiteboard.ts`, `services.ts` | Las herramientas. Usan las acciones de los controladores, como los botones                               |
| `guides.ts`                                | Qué es cada plantilla y qué se espera de sus tarjetas                                                    |
| `catalog.json`                             | Lo que ve un agente. Lo escriben las pruebas: `npx vitest run --root apps/web src/controllers/agents -u` |
| `removal.ts`, `backup.ts`                  | La copia y la pregunta antes de eliminar                                                                 |
| `person.ts`                                | Las preguntas que solo contesta la persona                                                               |
| `webLink.ts`, `handshake.ts`               | El enlace del navegador con el servidor                                                                  |

`apps/desktop/src/agentDoor.ts` es la entrada en el escritorio. Al cambiar una herramienta, copia `catalog.json` a `catalog/` de DuckBord_MCP.
