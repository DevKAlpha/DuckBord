# DuckBord — guía para Claude Code

DuckBord es una app de tableros Kanban (tipo Trello o Jira) para usuarios **técnicos y no técnicos**. La entrada debe ser muy fácil: un onboarding por perfil y plantilla. La app debe sentirse bien de usar. Más adelante se integrará con agentes de IA, GitHub, suites de Google y Microsoft, y herramientas DevOps.

**Nombre**: el nombre oficial es **DuckBord** (repo `DevKAlpha/DuckBord`, web `https://devkalpha.github.io/DuckBord/`). Antes se llamaba Devbord. Los identificadores internos siguen como `devbord` a propósito y **no se renombran**:

- los paquetes `@devbord/*`;
- las claves `devbord:*` de localStorage y la base IndexedDB, porque cambiarlas pierde los tableros y preferencias guardados;
- el formato de archivo `devbord.board`, para que se sigan importando las exportaciones viejas;
- la sala del estanque y el canal OAuth `devbord-oauth`.

## Reglas de arquitectura (del usuario, no negociables)

1. Stack: **React + Node.js + Tailwind CSS + TypeScript**.
2. Acceso actual: **GitHub Pages** (solo estático). El backend Node no corre en Pages.
3. Patrón **MVC** en web y en API.
4. **Docker** para todo (preparado para Dokploy).
5. Usar las **skills** del proyecto (`.claude/skills`) y las que se añadan.
6. Estética **pixel art moderna con toques Apple**: minimalista y con colores que combinen.
7. Claude gestiona los commits. **Una rama por apartado**.
8. Código **comentado**, estructurado y mantenible.
9. Compatibilidad futura con las APIs de **GitHub, Google y Microsoft** (y sus suites).

## Estructura

```
apps/web        React SPA (Vite). Se publica en GitHub Pages.
apps/api        Node + Express. Corre en Docker/Dokploy, no en Pages.
apps/desktop    App de escritorio (Electron): la misma web con tableros en SQLite local.
packages/shared Tipos + schemas zod compartidos (fuente única del modelo de dominio).
docker/         Dockerfiles. docker-compose.yml en la raíz.
```

### MVC en `apps/web/src`

- `models/`: entidades y **repositorios**. `BoardRepository` es la interfaz. Hoy se usa `IndexedDbBoardRepository`. `HttpBoardRepository` reemplazará al anterior cuando la API esté desplegada (se cambia en `models/repositories/index.ts`).
- `controllers/`: stores Zustand y hooks. Toda la lógica de negocio va aquí.
- `views/`: componentes React **presentacionales**. Nunca importan repositorios ni Dexie.
- `design/`: tokens y componentes UI base (pixel + Apple).
- `templates/`: plantillas de tablero por perfil. El contenido se escribe por idioma (`templates/locales/{es,en,ko}.ts`) con la misma estructura; un test compara las formas.
- `i18n/`: idiomas (español, inglés y coreano). Ningún texto visible va escrito en el código: se usa `t('clave')` (en vistas, `const t = useT()`; fuera de React, `t` importado). El español (`i18n/locales/es.ts`) es la fuente; `en.ts` y `ko.ts` se tipan contra él, así que una clave que falte no compila. Plurales con `_one`/`_other` y `t.n(clave, n)`. Fechas con `dateFormat()`. Inglés y coreano se cargan bajo demanda (junto con sus plantillas). Primera visita: idioma del navegador (es, ko; si no, en); el selector de la barra superior guarda la elección en `devbord:lang`. El coreano usa la fuente pixel Galmuri11 (`design/tokens.css`, solo se descarga si hay Hangul en pantalla).
- **Autocorrección** (historia 26), como Word: `views/components/SpellAssist` escucha todos los campos de texto con un solo listener; cada palabra se revisa una vez al terminar (espacio, puntuación o Enter). Las reglas son puras (`i18n/spelling/engine.ts`) y cada idioma tiene su lista (`i18n/spelling/{es,en,ko}.ts`, se cargan bajo demanda). Lo seguro se corrige solo con `execCommand('insertText')`, para que Ctrl+Z lo deshaga; deshacer una corrección deja esa palabra en paz (`devbord:spell-skip`). Las palabras cuyo sentido cambia con la tilde (más/mas, él/el, está/esta…) nunca se cambian solas: muestran una sugerencia (Popover API, dentro del `<dialog>` abierto). Un campo queda fuera con `spellCheck={false}` (nombres, enlaces, claves). Se apaga con el botón de la barra superior (`controllers/spellingController`, `devbord:spell`) y no corre en dispositivos solo táctiles (ya corrige el teclado del móvil). Nunca toca código entre comillas invertidas, enlaces, palabras con números ni nombres con mayúsculas internas (GitHub).
- `integrations/`: conexiones con suites de trabajo (Google, Microsoft, Slack). Cada conexión declara **herramientas con forma MCP** (`connections.ts`: nombre, descripción, JSON Schema, `run`), para que un agente o un servidor MCP en `apps/api` las use después. Las cuentas de Google y Microsoft usan OAuth en popup (`accounts.ts`: token para Google, PKCE para Microsoft; vuelve por `public/oauth.html`). El token va en `sessionStorage`, nunca en el tablero. Los Client ID salen de `VITE_GOOGLE_CLIENT_ID` y `VITE_MS_CLIENT_ID` (guía en `docs/integraciones.md`). Slack usa un webhook por tablero, guardado solo en `localStorage`. Los enlaces adjuntos (`Card.links`, solo http(s)) se reconocen por URL sin conectar nada. El estado vive en `controllers/connectionsController.ts` y las vistas en `views/connections/`.
- **Agentes de IA** (historia 22, `controllers/agents/`, guía en `docs/agentes.md`): el servidor MCP es otro repo, [DuckBord_MCP](https://github.com/DevKAlpha/DuckBord_MCP) (Rust). Las herramientas viven aquí (`tools.ts`) y usan los mismos intents que los botones; `catalog.json` lo escriben sus tests y se copia a ese repo.
  - Escritorio: puerta por tubería local con clave (`apps/desktop/src/agentDoor.ts`). La persona da permiso una vez, y se cambia en el menú Archivo.
  - Web: `duckbord web pair` y un WebSocket a `127.0.0.1:47824` (`webLink.ts`).
  - La puerta es un chunk aparte (`App.tsx`): el escritorio la abre siempre; un navegador, solo si está emparejado.
- `views/cursor/`: cursor pixel. Los sprites son **cursores nativos** (`cursor: url(data:svg)`, generados con los colores y el sombrero del tema): los dibuja el sistema, sin retraso ni JS por movimiento. Solo se marca con `data-pc` el control bajo el puntero y el resto hereda (`cursor.css`): no usar selectores de descendientes por elemento, triplican el recálculo de estilo. Una capa encima pone la selección (esquinas de dos tonos), las pistas y las chispas. Su estado vive en `controllers/cursorController.ts`. Se monta siempre con puntero fino: no se puede apagar (es parte de la marca).
- `models/collab/`: tiempo real de los tableros de **equipo**. `CollabTransport` es la interfaz; hoy usa `P2PTransport` (WebRTC con Trystero, sin servidor, funciona en Pages). El tablero vive en un CRDT de Yjs (`yBoard.ts`) que fusiona ediciones simultáneas. Para el servidor propio: implementar un transporte WebSocket en `apps/api` y elegirlo en `models/collab/index.ts` (`VITE_COLLAB_URL`). Yjs y Trystero se cargan solo al abrir un tablero de equipo.
- **Apariencia**: modo **oscuro por defecto** con botón claro/oscuro en la barra superior (`themeController.toggleMode`, guarda en `devbord:theme`; index.html lo aplica antes de pintar). El botón se oculta en temas de temporada. Los tableros pueden llevar un **tema de temporada** (`Board.skin`: halloween, christmas) con aspecto fijo, sin claro/oscuro: `controllers/themeController` pone `data-skin`, `design/skins.css` cambia tokens, columnas (`.kb-col`), tarjetas (`.kb-card`) y cursor, `views/board/SkinBackdrop` dibuja el fondo y los sprites son rejillas de texto en `design/skinSprites.ts`. El botón de la barra superior reduce animaciones (`controllers/motionController`, guarda la elección). **Modo para daltónicos** (historia 49): otro botón de la barra superior (`controllers/colorblindController`, `devbord:colorblind`, pone `data-colorblind` en <html>) añade a cada color de la paleta de etiquetas un patrón pixel de 8×8 (`design/colorblind.css`: rojo macizo, azul barras horizontales, naranja verticales, amarillo diagonales, verde puntos, morado damero, gris cuadro hueco). Se pinta con máscara en el color de tinta, así sigue al tema. `.cb-swatch` solo aparece en este modo (en `Badge`: etiquetas, tipos, prioridades y opciones de campos; y junto al anillo de las columnas con color); `.cb-fill` es un cuadro de color que gana el patrón (menú de columna).
- **Estanque de patitos** (inicio): `views/components/DuckPond` + `pondPhysics` (agua con ondas y patitos que chocan). Un patito por persona o agente en línea: `controllers/lobbyController` entra en una sala pública del mismo transporte P2P y solo anuncia `kind` (user/agent), nunca nombres ni datos.
- **Bandeja de entrada** (historia 44): ideas sueltas privadas, solo en este dispositivo (`controllers/inboxController`, `devbord:inbox`, máx. 100 de 256 caracteres; nunca dentro de un tablero). Botón con contador en la barra superior y panel lateral `views/components/InboxPanel` (no modal). En la vista Tablero, `BoardCanvas` monta el panel dentro de su `DndContext` (portal, `hosted`) y las ideas se arrastran a una columna (`DragKind` `idea`, `addCard(..., { index })`); en el resto, `AppShell` lo monta y "Llevar a…" elige la columna del tablero abierto (`boardId`, lo pone `BoardPage`). Un tablero que no la acepta (archivado) deja la idea en la bandeja.
- `views/team/`: presencia (avatares, estado, Invitar), cursores remotos y petición de nombre.
- **Observador y revocar acceso** (historia 43, tableros de equipo, sin servidor): `models/collab/teamKeys.ts` deriva de `shareKey` (el secreto de editor) una clave Ed25519; su mitad pública es `viewKey`.
  - `viewKey` es la contraseña de la sala para todos y el secreto del enlace de observar (`#/watch/:id/:viewKey`); la sala se llama `<id>:<8 primeros de viewKey>`.
  - Cada cambio de un editor viaja firmado (64 bytes de firma + update de Yjs). Todos verifican y **descartan lo que no firme un editor**, así un observador no cambia nada ni con una app modificada. Los observadores no envían cambios ni siembran el documento, y en la presencia llevan `viewer`.
  - `shareKey` **nunca va en el documento** (salió de `META_KEYS`; `forgetSecrets` la borra de documentos viejos). `collabController` pone las claves de la sesión al leer el tablero. `Board.viewKey` es solo local (lo tiene el observador) y la exportación vacía las dos.
  - `isObserver(board)` (shared): `boardController.mutate` ignora esos tableros, `setTeamKeys` cambia las claves locales. Vista: insignia "Solo lectura", `readOnly` en `BoardCanvas`, `ColumnView`, `CalendarView` y `CardDetailModal` (`<fieldset disabled>`); los observadores no entran en `members`.
  - "Invitar" es un menú: enlace para editar, para observar y "Regenerar enlaces…" (`collabController.rotate`: sale de la sala, nueva `shareKey`, sala nueva). `JoinPage` actualiza las claves si el tablero ya existe con otras.
  - Rompe la compatibilidad con 0.2B-pre y anteriores: no se encuentran en la sala hasta actualizar (los datos se fusionan al volver a verse).
- **Personas asignadas** (historia 39, solo tableros de equipo): la identidad tiene un `id` estable (`identityController`, `devbord:identity`). `Board.members` recuerda a quien abrió el tablero (`joinTeam` → `upsertMember`, desde `BoardPage`) y `Card.assignees` guarda sus ids (máx. 10). En Yjs, los miembros van en el mapa raíz `members` (una clave por persona, nunca se borra), para que dos personas que entran a la vez no se pisen; `collabController` relee el tablero cuando cambia. Avatares en la tarjeta (`Avatar small` de `TeamBar`), fila "Personas" con "Asignarme" en el detalle y filtro "Asignadas a mí" (`CardFilter.mine`, `cardMatches(..., me)`). Los tableros vinculados siguen con los asignados de GitHub.
- `views/sketch/` + `models/sketch/` + `controllers/sketchController.ts`: **pizarra** superpuesta al tablero (trazos, formas, texto y notas adhesivas). Vive en un documento Yjs: local para tableros individuales (`docStore`, clave `sketch:<id>`) y dentro del documento de colaboración para los de equipo, así se sincroniza en vivo por la misma sesión. Deshacer con `Y.UndoManager` (solo lo propio). Se carga bajo demanda. Aspecto de Excalidraw (historia 24): los trazos se dibujan a mano (`views/sketch/render.ts`: rough.js para formas, iconos y pasos, con una semilla por trazo para que se vean igual en todas las pantallas; perfect-freehand para lápiz y marcador), papel de puntos y texto con fuente a mano (Shantell Sans, Gaegu para coreano, se pide al abrir la pizarra). Herramientas: seleccionar (mover, redimensionar por las esquinas, cambiar estilo, duplicar, borrar), lápiz, marcador, línea, flecha, rectángulo, rombo, círculo, texto, nota, iconos propios de DuckBord (`views/sketch/icons.ts`), pasos numerados, borrador y láser. Panel de estilo (`StylePanel`): color, grosor, línea, trazo a mano y relleno; con selección cambia lo seleccionado. Atajos como Excalidraw (V, P, L, A, R, D, O, T, K…). Los tableros individuales tienen **varias pizarras** (`SketchBook`, lista en `sketch.sheets` del mismo documento) con selector; los de equipo comparten **una sola** pizarra a propósito (sin selector, para no desorientar al equipo). En equipo, la presencia lleva el puntero de la pizarra (`pen`, con `laser`) y la nota que cada uno edita (`editingNote`).
- **Escritorio** (historia 27, `apps/desktop`, guía en `docs/escritorio.md`): Electron carga la web compilada (`npm run web -w @devbord/desktop` la copia a `apps/desktop/web`) desde el esquema propio `duckbord://app` (origen real: localStorage, módulos y fetch funcionan como en la web). El preload expone `window.duckbord` (`DesktopBridge` en shared): `models/desktop.ts` lo detecta, y entonces `DesktopBoardRepository` y `docStore` guardan en SQLite (`apps/desktop/src/store.ts`, `node:sqlite`, sin módulos nativos; migraciones con `PRAGMA user_version`, solo se añaden pasos). Datos en la carpeta del usuario (`%APPDATA%\DuckBord`), nunca en la del programa. Registro de errores en `logs/duckbord.log` (`src/log.ts`: errores del proceso principal, de la base, de la página con su stack y avisos de consola; rota al pasar 1 MB). Menús y corrector nativo siguen el idioma de la web (`setLocale`). Ventana con `contextIsolation` + `sandbox`; los enlaces se abren en el navegador. Instalador de Windows por defecto en `Program Files (x86)\DuckBord` (`resources/installer.nsh`), por pedido del usuario. Electron va fijado a una versión exacta (electron-builder lo exige). La versión pública es `displayVersion` en `apps/desktop/package.json` (0.2C-pre: nombres de los instaladores, etiqueta, Release y Acerca de); `version` sigue numérica (0.2.2) porque npm y el instalador de Windows lo exigen. Una etiqueta con guion (`v0.2C-pre`) se publica como pre-release. Configuración del instalador en `apps/desktop/electron-builder.ts`. Instaladores de los 3 sistemas con `.github/workflows/desktop.yml`; una etiqueta `v*` los publica en GitHub Releases.
- Tableros **individuales** y **de equipo** se eligen al crear (`Board.mode`) y nunca se mezclan: se listan por separado.
- **Importar de Trello** (historia 28): el botón "Importar JSON" del inicio también acepta la exportación JSON de un tablero de Trello. `models/boardFile.parseBoardFile` la reconoce (`isTrelloBoard`) y `models/trello.ts` la convierte (puro, con tests):
  - listas abiertas → columnas, con `softLimit` como WIP;
  - tarjetas abiertas con su `idShort` como número;
  - etiquetas, vencimientos, checklists y adjuntos web;
  - campos "Story points" y "Priority" (con `snapPoints`/`priorityOf` de shared).

  La fecha de inicio y el recordatorio (`dueReminder`, al valor de `REMINDER_DAYS` más cercano) también se importan. Lo archivado, los miembros y los comentarios no. El tablero toma el perfil preferido, o técnico si trae puntos o prioridad.

- **Guardar como plantilla** (historia 45): "Exportar → Guardar como plantilla…" (`views/board/SaveTemplateModal`, con "Deshacer" al guardar). `templates/fromBoard.ts` (puro, con tests) convierte el tablero en un `BoardTemplate`: columnas (WIP, descripción y color), etiquetas, campos, `cardTemplate` y hasta 100 tarjetas modelo, con las fechas relativas (`dueInDays`, `startInDays`) y las subtareas sin marcar. No guarda comentarios, actividad, personas, espejos ni automatizaciones. Se guardan en este dispositivo (`models/userTemplates`, `devbord:templates`, máx. 10) y salen en "Mis plantillas" de `NewBoardModal` (`controllers/templatesController`), con su perfil bloqueado y botón para eliminarlas.

### MVC en `apps/api/src`

`routes → controllers → services → models`. La validación usa los schemas de `@devbord/shared`.

### GitHub Projects (estilo Zenhub)

- Un tablero con `Board.github` es **espejo de un Project v2**, y GitHub es la fuente de verdad. Los ids se reutilizan: `Column.id` = opción de Status (`none` = sin estado), `Card.id` = item del Project, `Label.id` = etiqueta del repo.
- API (`apps/api/src/github`):
  - Inicia sesión con la GitHub App (OAuth de usuario). La web solo guarda un id de sesión opaco; los tokens se guardan cifrados en SQLite (`node:sqlite`, `DATA_DIR`).
  - `ProjectMapper` convierte el Project en un Board.
  - `ProjectOps` valida las ops con zod y las escribe por GraphQL como el usuario.
  - `LiveHub` avisa por SSE. Lo disparan los webhooks firmados y un sondeo de los Projects abiertos.
  - `GITHUB_FAKE=1` levanta un GitHub en memoria para tests y pruebas locales.
  - Inicio de sesión con código (Device Flow, `POST /api/github/device` y `/device/:flow`): sin Client secret. GitHub se consulta como mucho una vez por su intervalo.
- **Escritorio sin servidor** (historia 19):
  - `apps/desktop/src/githubServer.ts` corre solo el módulo de GitHub (`localApp.ts`) en 127.0.0.1. `main.ts` le reenvía `duckbord://app/api/github/…` (mismo origen, sin CORS). El puerto exige una clave aleatoria y el Host exacto.
  - Usa una **OAuth App** (`Ov23lizo0fxxX37iVIvA`, slug vacío), no una GitHub App: solo la OAuth App llega a los Projects de una cuenta personal. Permisos `repo read:org project`; el enlace "¿Falta un Project?" lleva a su página en los ajustes del usuario (`accessUrl`, `oauthApp`).
  - Client ID en `apps/desktop/package.json` (`githubApp`), o `DUCKBORD_GITHUB_CLIENT_ID`; `DUCKBORD_GITHUB_FAKE=1` usa el GitHub falso. Sin Client ID, GitHub sale sin configurar.
  - Tokens en `github.db`, cifrados con una clave que guarda `safeStorage` (`github.key`). Sondeo cada 30 s, sin webhooks.
  - La web lo detecta con `window.duckbord.github` (`GITHUB_API` = su origen) y entra con código (`views/connections/GithubCodeSignIn`) en vez de popup.
- Web:
  - `controllers/githubController` hace el sign-in (popup en la web, código en escritorio), encola las ops en orden y aplica los snapshots con `mergeSnapshot` (shared), que conserva lo que solo existe en DuckBord.
  - `boardController` le pasa las ops de cada intent mediante `setGithubSink`. Solo manda los campos que cambiaron.
  - Las columnas de un tablero vinculado no se editan en DuckBord (son el campo Status y se editan en GitHub).
- Guía de configuración (GitHub App, variables, despliegue): `docs/github.md`.

## Git

- Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`, `ci:`).
- **Ramas por apartado** (permanentes, una por área de la app). Todo cambio se hace en la rama de su área y **se hace push a esa rama directamente**, sin preguntar:
  | Rama                | Apartado                                                                                                               |
  | ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
  | `area/shared`       | `packages/shared`: modelo de dominio, schemas, operaciones puras                                                       |
  | `area/design`       | `apps/web/src/design` + `views/cursor`: tokens, componentes base, animaciones, cursor pixel                            |
  | `area/board`        | `views/board`, `controllers/boardController`: tablero, columnas, tarjetas, DnD, estados                                |
  | `area/boards`       | `views/pages`, `views/components`, `templates`, `models/boardFile`: inicio, onboarding, plantillas, importar/exportar  |
  | `area/collab`       | `models/collab`, `views/team`, `controllers/collab*`, `controllers/identity*`: tableros de equipo en tiempo real       |
  | `area/sketch`       | `views/sketch`, `models/sketch`, `controllers/sketchController`: pizarra y notas adhesivas                             |
  | `area/integrations` | `integrations/`, `controllers/connections*`, `views/connections`: Google, Microsoft, Slack                             |
  | `area/api`          | `apps/api` (incluye el módulo GitHub `apps/api/src/github`)                                                            |
  | `area/desktop`      | `apps/desktop`, `models/desktop.ts`, `models/repositories/DesktopBoardRepository.ts`: app de escritorio e instaladores |
  | `area/infra`        | Docker, CI/CD, configuración, documentación                                                                            |
- Un cambio que toca varias áreas va en la rama del área principal y se menciona en el commit.
- Flujo: `area/*` (push directo) → merge `--no-ff` a **`develop`** (integración; el CI corre en cada push) → **`main` = producción**.
- Antes de empezar en un área: `git switch area/<x> && git merge develop`, para partir de lo último integrado.
- **`main` solo se actualiza con aprobación explícita del usuario**, después de validar en `develop` (lint, typecheck, tests, build y prueba en el navegador). Cada push a `main` despliega GitHub Pages.
- Las ramas `feat/*` y `fix/*` antiguas son historial; no se usan para trabajo nuevo.
- **Sin atribución de IA**: nunca añadir `Co-Authored-By` ni "Generated with Claude Code" en commits o PRs. El único autor es la cuenta del usuario (DevKAlpha).

## Código

- TypeScript `strict`. Nada de `any` salvo con un comentario que lo justifique.
- JSDoc en los exports públicos. Los comentarios explican el **por qué**, no el qué.
- Accesibilidad: todo lo arrastrable también se opera con teclado (dnd-kit KeyboardSensor). Usar labels y foco visible.
- Mobile-first. Pantallas de portátil: el inicio y el Calendario hacen un solo scroll bajo la barra superior; el Kanban deja la cabecera fija y cada columna con su scroll; la Tabla y el Timeline, la cabecera fija y su propio scroll; el Dashboard, un solo scroll como el Calendario. Por debajo de 1800 px de ancho, la barra del tablero solo muestra iconos (`ToolButton` en `BoardPage`, `compact` en `ExportMenu`; el nombre queda como `aria-label` y pista del cursor). La variante `short:` de Tailwind (`tokens.css`, ≤820 px de alto) ajusta los rellenos. En el móvil, el logo de la barra superior es solo el pato (`Logo compact`).
- Animaciones: usar los helpers de `design/motion.ts` (`animateIn/Out/Land/Flash/Shake`, `flip`). Solo `transform`/`opacity`/`clip-path` y `steps()`. **Todo efecto queda dentro de la caja de su elemento** (las listas hacen scroll y recortan): nada de escalar hacia fuera, brillos ni sombras difusas; para chispas o destellos usar `pixelBurst`/`animateFlash`, que dibujan en una capa recortada a la tarjeta. Sombras pixel duras (`shadow-pixel`, `shadow-lift`). Respetar `html[data-motion="lite"]` (solo hardware modesto; el ajuste "reducir movimiento" del SO no las apaga, decisión de producto): nada de bucles decorativos ni filtros en lite. Lite se activa solo para la sesión si se miden menos de ~40 fps (`watchMotion` en `controllers/motionController`). Los bucles decorativos se detienen con la Web Animations API cuando no se ven: detrás de un modal y al arrastrar (`holdLoops`), y en columnas fuera de pantalla (`pauseLoopsOffscreen`). Se cancelan y se vuelven a reproducir, no se pausan: una animación de transform en pausa conserva su capa del compositor, y las arañas de las telarañas hacían re-componer todo el tablero en cada fotograma del arrastre. Medir antes de optimizar: coste de main thread con Edge headless y CDP (`Performance.getMetrics`).
- **Rendimiento** (historia 11): `node scripts/perf/measure.mjs` (tras `npm run build -w @devbord/web`) sirve la compilación y la abre en Edge o Chrome headless con la CPU 4× más lenta. Mide el JS hasta que se ve el inicio, el chunk principal, abrir un tablero de 200 tarjetas (tiempo, tarea más larga y nodos del DOM), arrastrar una tarjeta (fps) y el inicio en reposo y con la pestaña oculta. `--cpu 1` mide sin ralentizar, `--profile` guarda perfiles de CPU y `--trace` el tiempo de estilo, layout y pintado. Con otras cargas en la máquina los tiempos varían mucho: comparar alternando antes y después, y fiarse de los nodos, los kB y el tiempo de CPU del hilo principal (`tdur` de la traza), que casi no dependen de la carga. Vista Tabla: la lista de etiquetas de una celda solo existe abierta y los selectores crean sus opciones al primer uso (`CellSelect`).
  - Los sprites pixel se dibujan con un `<path>` por color (`design/pixelPath.ts`), nunca un `<rect>` por píxel: las telarañas llevaban el tablero de prueba a 25 600 nodos (hoy 5 300).
  - La pantalla del tablero (`BoardPage`, con las vistas y dnd-kit) y la bandeja se cargan bajo demanda; `App` descarga `BoardPage` 2 s después de mostrar el inicio, así abrir un tablero no espera a la red.
  - Las colisiones del arrastre buscan primero la columna bajo el puntero y luego solo sus tarjetas (`SortableContext id={column.id}`). FLIP no mide en el primer render del tablero: espera dos fotogramas.
  - Probado y descartado: `content-visibility: auto` en las tarjetas abre antes, pero alarga el inicio del arrastre (de ~100 a ~600 ms).
- **Recorrido** (botón en el tablero): cada tarjeta guarda las columnas por las que pasa (`Card.trail`, últimas 50; `cardTrail` en shared rellena las antiguas). `views/board/journey.ts` calcula los movimientos (puro, con tests) y `JourneyModal` dibuja el diagrama pixel (adelante arriba, atrás abajo) y el recorrido de cada tarjeta.
- **Favicon por tema** (historia 21): `themeController` pone el pato disfrazado según el tema (`duckFaviconUri` en `design/duck.ts`): diablito en Halloween (cuernos con diadema) y reno en Navidad (astas y nariz roja). Vuelve a `favicon.svg` en el tema por defecto. Los patitos del estanque llevan el mismo disfraz (`DUCK_HATS`: `grid` en la cabeza, `marks` sobre el pato).
- Estados de tarjeta (telaraña, caliente, congelada): lógica pura en `views/board/cardMood.ts`, sprites en `MoodDecor.tsx`.
- **Títulos de tarjeta** (historia 29): hasta 500 caracteres (`CARD_TITLE_MAX`); la tarjeta muestra 4 líneas y el detalle el resto. En tableros vinculados a GitHub el límite es 256 (`GITHUB_TITLE_MAX`, el de las issues), en el compositor, el detalle y las ops de la API.
- **Checklist** (historia 30): `Card.checklist` (máx. 50 subtareas de 300 caracteres) se edita en el borrador del detalle (`views/board/CardChecklist`) y se guarda con la tarjeta. La tarjeta muestra el progreso "3/5" con una barra (`checklistProgress` en shared). No viaja a GitHub: `mergeSnapshot` lo conserva. "Ocultar marcadas" es solo de la vista, no se guarda.
- **Buscar y filtrar** (historia 31): `views/board/FilterBar` (cabecera del tablero) edita un filtro por tablero que vive en memoria durante la sesión (`controllers/filterController`, nunca se guarda en el tablero). `cardMatches` es puro: el texto ignora mayúsculas y tildes y busca en título, descripción, `#número`, etiquetas y subtareas; dentro de un grupo basta una opción y todos los grupos usados deben cumplirse. `BoardCanvas` pasa a cada columna sus `visibleCards` (chip con lupa y número) y atenúa u oculta las que no tienen coincidencias; el arrastre sigue calculando sobre el tablero completo. El filtro también va en la dirección (historia 51, `#/b/<id>?q=beca&label=Urgente&due=week`; etiquetas por nombre): `useFilterInAddress` (en `BoardPage`) lo lee al abrir un enlace y lo reescribe con cada cambio (`replace`, así Atrás sigue saliendo del tablero); lo que no encaja en el tablero se descarta.
- **Comentarios, actividad y papelera** (historia 32), en shared:
  - `Card.comments`, máx. 200;
  - `Card.activity`, las últimas 50: creada, movida, editada (con los campos) o restaurada;
  - `Board.trash`, las 30 últimas tarjetas borradas.

  Quién: `boardController.actor()`, el nombre del equipo en tableros de equipo y `null` en los individuales. El controlador registra la actividad en cada acción (`recordActivity`/`recordMoves`, con la misma hora que el paso de `Card.trail`).

  `removeCard` manda la tarjeta a la papelera, salvo en tableros vinculados a GitHub, donde se borra como antes. Los comentarios se guardan al momento, no con "Guardar".

  `views/board/CardActivity` muestra la línea de tiempo (`activity.ts`, pura; las tarjetas antiguas cuentan sus movimientos desde `Card.trail`). `TrashModal` restaura o vacía.

  En equipo, los comentarios van como `Y.Array` dentro de la tarjeta (`yBoard.ts`), para que dos comentarios simultáneos no se pisen; la papelera es un valor más del tablero. La exportación JSON sale sin papelera.

- **Vista Calendario** (historia 34): el selector de vista de la cabecera (Tablero, Calendario, Tabla, Timeline, Dashboard; estado de la página, no se guarda; en portátiles solo la vista abierta lleva su nombre) cambia `BoardCanvas` por `views/board/CalendarView`. Hay vista de mes (6 semanas, 3 tarjetas por día y "+n más", que abre esa semana) y de semana. Los días son `YYYY-MM-DD` locales (`calendarGrid.ts`, puro, con tests); la semana empieza el lunes en español y el domingo en inglés y coreano.
  - Mover: arrastrar una tarjeta a otro día (dnd-kit) o Alt+flechas (un día o una semana), que cambia `dueDate`.
  - Crear: "+" crea en la primera columna con esa fecha (`addCard(..., { dueDate })`). No se ofrece en tableros vinculados a GitHub, que solo mueven si el Project tiene campo de fecha.
  - Respeta el filtro (#31) y abre el mismo detalle. En el móvil, la semana es una lista y el mes solo cuenta las tarjetas.
  - Al mover una tarjeta, su inicio se corre los mismos días (#38).
- **Vista Tabla** (historia 33, `views/board/table/`): una fila por tarjeta, como una hoja de cálculo. Columnas: tarjeta, columna, etiquetas, prioridad, puntos y sprint (según el perfil), vencimiento y los campos personalizados (#42).
  - Un encabezado ordena por su columna; otra vez, al revés; la tercera, vuelve al orden del tablero (`tableRows.ts`, puro, con tests). Cada columna ordena por su sentido: prioridad alta primero, columnas en el orden del tablero, "Sprint 2" antes de "Sprint 10". Lo vacío va al final en los dos sentidos.
  - Las celdas se editan en el sitio y se guardan al momento, con los mismos intents y reglas que el detalle (`duePatch`: recordatorio por defecto, recurrencia y inicio). El texto se guarda con Enter o al salir. En tableros vinculados, cada campo solo se edita si el Project lo tiene.
  - Respeta el filtro (#31) y abre el mismo detalle (`views/board/BoardCardDetail`, compartido con Calendario y Timeline). Cabecera y nombres de tarjeta fijos al hacer scroll.
- **Vista Timeline** (historia 40, `views/board/timeline/`): cada tarjeta es una barra de su inicio a su vencimiento (#38), en el carril de su columna; con solo una de las dos fechas, un día.
  - `timeline.ts` (puro, con tests) reparte las barras en filas cuando se solapan. Si el título no cabe en la barra, va justo al lado y su espacio queda reservado en la fila: nada lo tapa (se mide con canvas en la fuente de la app).
  - Escalas Días, Semanas y Meses; "Hoy" lleva a la fecha de hoy. Vencidas en rojo, hechas (última columna) apagadas con ✓, con leyenda. Cuenta las tarjetas sin fechas, que no salen.
  - Respeta el filtro y abre el mismo detalle. Nombres de carril y eje de fechas fijos al hacer scroll.
- **Dashboard** (historia 35, `views/board/dashboard/`): cifras (tarjetas, hechas, vencidas), tarjetas por columna, vencimiento, etiqueta y tipo (`dashboard.ts`, puro, con tests) y el **burndown** de un sprint (solo perfil técnico). El filtro (#31) acota todo.
  - Las barras son tablas (nombre, barra fina y número en la punta). Las etiquetas usan su color; vencidas, el de peligro; el resto, el acento.
  - Burndown: los story points pendientes al final de cada día, leídos del recorrido de cada tarjeta (`Card.trail`), contra la línea ideal (discontinua). Una tarjeta cuenta desde que se creó, así el alcance añadido sube la línea. Las tarjetas sin puntos se cuentan aparte. Cursor con puntero o flechas, y "Ver como tabla".
  - Fechas del sprint (`packages/shared/src/sprints.ts`, con tests): `Card.sprint` sigue siendo un nombre y `Board.sprints` (máx. 50) guarda el inicio y el fin de cada uno, editables desde el Dashboard ("Cambiar fechas", intent `saveSprint`; "Calcular de las tarjetas" las borra). Sin fechas guardadas: la iteración de GitHub con ese nombre, o se calculan de las tarjetas (del inicio o creación más temprano al vencimiento más tardío; sin vencimientos, dos semanas). Máximo un año. En equipo, `sprints` va en `META_KEYS`.
- **Calendario suscribible (iCal)** (historia 50): botón "Suscribirse" de la vista Calendario (`views/board/CalendarFeedModal`, estado en `controllers/calendarFeedController`). Enlace de solo lectura con los vencimientos del tablero, que el calendario refresca solo.
  - El feed es puro y compartido: `boardCalendar` (`packages/shared/src/calendarFeed.ts`, con tests). Un evento de día completo por tarjeta con vencimiento (del inicio al vencimiento), "✓" en la última columna, etiquetas como `CATEGORIES` y la alarma relativa a las 9:00 (`reminderTrigger`). Textos neutros (sin idioma) y `DTSTAMP` = `updatedAt`, así un tablero sin cambios da el mismo texto.
  - **Escritorio**: `apps/desktop/src/calendarServer.ts` sirve `http://127.0.0.1:47823/cal/<token>.ics`, leído de SQLite en cada petición (tabla `calendar_feeds`, migración 2). Solo escucha si hay enlaces, solo GET/HEAD, y comprueba el Host (rebinding DNS). Para Outlook, Calendario de Apple o Thunderbird del mismo equipo, con DuckBord abierto. Bridge `window.duckbord.calendar` (`get`, `create` = regenerar, `remove`); borrar el tablero borra su enlace.
  - **Servidor** (`apps/api`, `/api/calendar`): `POST` crea `{ id, secret }`, `PUT /:id` con `Bearer secret` publica el `.ics` (`isCalendarFeed`, máx. 1 MB), `DELETE /:id` lo borra y `GET /:id.ics` es el enlace público, para Google Calendar y Outlook en la web. Se guarda en `DATA_DIR/calendar.db` (solo el hash del secreto; máx. `CALENDAR_MAX_FEEDS`, 10 000). La web usa el mismo servidor que GitHub (`VITE_GITHUB_API_URL`): `watchCalendarFeeds` (en `App`) vuelve a publicar cada tablero con enlace 3 s después de cambiar, solo con la app abierta. El id y el secreto quedan en `devbord:calfeeds`, nunca en el tablero ni en la exportación.
  - Sin escritorio ni servidor (Pages hoy), el modal lo explica y queda "Llevar al calendario" de cada tarjeta.
- **Color y plegado de columnas** (historia 37):
  - Menú "…" de cada columna (`views/board/ColumnMenu`): está en la capa superior (Popover API, `popover="auto"`), porque la columna es una pixel box recortada.
  - Color: `Column.color` toma la paleta de las etiquetas (`--label-*`), que ya sigue al tema. `frames.css` tiñe el fondo y pinta una franja arriba con `--pxb-fill`, que se anula en los hijos porque las variables se heredan.
  - Plegado: es una preferencia personal, no del tablero (`controllers/columnFoldController`, `devbord:folded`), para que en equipo no se oculte a los demás. La columna plegada es una franja con nombre, contador y coincidencias del filtro; sigue aceptando tarjetas (`useSortable` con `draggable` desactivado).
- **Fecha de inicio y recordatorios** (historia 38):
  - `Card.startDate` (no posterior al vencimiento) y `Card.reminder`, que son los días antes del vencimiento (`REMINDER_DAYS`: 0, 1, 2 o 7). Avisa siempre a las 9:00 locales (`reminderTime` en shared).
  - Los dos campos son solo de DuckBord: `mergeSnapshot` los conserva.
  - La tarjeta muestra "8 dic – 9 dic" (`describeDates` en `cardMeta.ts`).
  - Al poner el primer vencimiento, el detalle propone un recordatorio de 1 día; los datos antiguos siguen sin recordatorio.
  - Los avisos solo salen con la app abierta: `controllers/reminderController` (`dueReminders`, pura, y `devbord:reminded` para no repetir) y `views/components/ReminderToasts`, montado en `AppShell`. Con permiso, también salen como notificación del sistema; el permiso se pide con un clic en el detalle. En escritorio, `main.ts` permite `notifications` y fija el AppUserModelId.
  - Para cuando la app está cerrada, "Llevar al calendario" crea el evento de inicio a vencimiento con alarma (`VALARM` en el `.ics` y `reminders` en las APIs de Google y Microsoft).
- **Tarjetas recurrentes** (historia 47): `Card.recurrence` (`every`: daily, weekdays, weekly, monthly-day, monthly-weekday), lógica pura en `packages/shared/src/recurrence.ts` (con tests).
  - Necesita vencimiento. Las mensuales guardan su ancla (`day` 1–31 o `week` 1–5, 5 = último) tomada del vencimiento, para que un mes corto no la mueva para siempre (31 → 28 feb → 31 mar).
  - Hecha = llega a la **última columna**. `boardController.mutate` pasa cada cambio por `applyRecurrence`: vuelve una tarjeta nueva a la primera columna con el mismo contenido, subtareas sin marcar, el siguiente vencimiento (nunca ya vencido: `nextDue` alcanza a hoy) y el inicio corrido los mismos días. La hecha se queda en la última columna como registro y pierde `recurrence`, así no se repite dos veces.
  - Detalle: selector "Repetir" (las opciones se escriben desde el vencimiento: "Cada semana, el lunes", "Cada mes, el tercer martes", `recurrenceText` en `cardMeta.ts`); la tarjeta muestra ↻ junto a la fecha. No se ofrece en tableros vinculados a GitHub (una tarjeta nueva sería una issue nueva) ni se refleja en espejos.
- **Automatizaciones sin código** (historia 36): `Board.rules` (máx. 50), motor puro en `packages/shared/src/automation.ts` (con tests).
  - Disparadores: tarjeta creada en o llegada a una columna, subtareas completadas, botón en el detalle y programada (cada día o semana, a una hora, sobre una columna). Acciones (1–5, en orden, todas idempotentes): etiqueta, mover, vencimiento a n días, prioridad (solo perfil técnico) y marcar o desmarcar subtareas.
  - `boardController` pasa `addCard`, `moveCard(s)`, `updateCard` e `importCards` por `applyRules` en el mismo cambio. **Una regla nunca dispara otra** (sin cadenas ni bucles). Lo que hace queda en la actividad con `Activity.rule` ("Automatización · …"). Una acción con columna o etiqueta borrada se salta.
  - Las programadas corren con el tablero abierto (`useScheduledRules`, cada minuto); si su hora pasó con la app cerrada, corren una vez al abrir (`lastRunAt`). En equipo, `rules` viaja por Yjs como valor del tablero (`META_KEYS`).
  - Vista en `views/board/rules/`: botón "Automatizar" de la cabecera, "Automatizar esta columna…" en el menú de columna (#37) y la fila "Botones" del detalle. El panel abierto vive en `controllers/rulesController` (`useRulesPanel`).
  - Los tableros vinculados a GitHub no tienen automatizaciones: GitHub manda y sus cambios no viajarían.
- **Campos personalizados** (historia 42): `Board.fields` (máx. 20; casilla, fecha, lista con opciones de color, número o texto; `showOnCard`) y `Card.fieldValues` (id de campo → valor). Ops puras en `packages/shared/src/fields.ts` (`saveField`, `removeField`, `cleanFieldValues`: un valor que ya no encaja se descarta).
  - Como el campo es del tablero, todas sus tarjetas lo tienen; en el detalle, `views/board/fields/CardFields` lo edita con el borrador.
  - "Gestionar campos" abre `FieldsModal` (estado en `controllers/fieldsController`, montado en `BoardPage`): sugeridos con un clic (Riesgo, Esfuerzo, Estado y Prioridad solo si el perfil no la trae), creados en el idioma de quien los añade (`fieldsText.ts`, puro, con tests).
  - La tarjeta muestra hasta 3 chips (`fieldChips`); la búsqueda (#31) mira textos y opciones. En equipo, `fields` va en `META_KEYS`. Importar de Trello trae sus demás campos personalizados. No se ofrecen en tableros vinculados a GitHub.
- **Asistente IA** (historia 46): `integrations/ai/` define `AiProvider` (`provider.ts`): `planBoard` (tablero desde un objetivo), `summarize` y `subtasks` (tarjeta). Hoy solo existe el **proveedor de prueba** (`localProvider.ts`: reglas sencillas, sin red ni modelo, textos `ai.mock.*` en el idioma de la app); las vistas lo avisan junto a cada propuesta. El proveedor de Claude (clave propia o `apps/api`) se elegirá en `integrations/ai/index.ts`.
  - Todo es una **propuesta que se revisa antes de aplicar**: `controllers/aiController` pide y devuelve (`useAiTask`: pensando/fallo), nada cambia hasta aceptar.
  - "O pídeselo a la IA" en `NewBoardModal` (`views/components/AiBoardPlanner`): objetivo → columnas y tarjetas con casillas para desmarcar; la propuesta sustituye a las plantillas hasta "Descartar" (cambiar de estilo también la descarta) y se crea con el botón de siempre (`boardFromPlan`, puro, con tests).
  - "Asistente IA" en el detalle (`views/board/CardAssistant`): resumir (va al principio de la descripción) y proponer subtareas (con casillas); lo aceptado entra en el borrador y se guarda con "Guardar".
  - **Marca de IA**: `Activity.ai`. Las tarjetas de un tablero propuesto nacen con "Con IA · Creada…" y `updateCard(..., ai)` separa los campos aceptados de la IA de las ediciones propias. La línea de tiempo lo muestra con el icono `sparkle`.
- **Editar el tablero describiendo el cambio** (historia 48): botón "Pedir un cambio" en la cabecera (`views/components/AiEditModal`; no en tableros vinculados a GitHub ni para observadores).
  - Los pasos son `BoardEdit` (`packages/shared/src/boardEdits.ts`, puro, con tests): añadir, renombrar, mover o borrar columna, límite WIP y añadir tarjeta. Las columnas y tarjetas nuevas llevan su id desde la propuesta, para que un paso posterior las nombre. `applyEdits` devuelve también los pasos que **lo revierten**, calculados sobre el tablero de antes: revertir deshace solo lo suyo y conserva lo que otros cambiaron entretanto (una columna nueva que ya tiene tarjetas no se borra).
  - `AiProvider.planEdit` convierte la frase en pasos. El proveedor de prueba usa `integrations/ai/editParser.ts` (español e inglés; coreano con nombres entre comillas; varias peticiones separadas por `;`, línea nueva o "y luego"). Sin posición, la columna nueva va antes de la última, para que "Hecho" siga al final. Lo que no puede hacer vuelve como nota: columna no encontrada, frase no entendida, o columna con tarjetas (nunca borra tarjetas).
  - Flujo: frase → vista previa en palabras (`aiEditText.describeEdits`) → "Aplicar" (`boardController.editBoard`, un solo cambio, las tarjetas nuevas con "Con IA") → "Revertir". El último cambio de cada tablero se puede revertir durante la sesión aunque se cierre el panel (`useAiEdits` en `controllers/aiController`).
- **Tarjetas espejo** (historia 41): la misma tarjeta en varios tableros **individuales** (no de equipo, no vinculados, no archivados: `canMirror`). Lógica pura en `packages/shared/src/mirror.ts`.
  - `Card.mirror` apunta al original (`{ boardId, cardId }`); un espejo de un espejo apunta al original.
  - Se reflejan `MIRROR_FIELDS` (título, descripción, fechas, recordatorio, tipo, prioridad, puntos, sprint, enlaces, subtareas, comentarios) y las etiquetas por nombre. Cada tablero conserva su columna y orden, actividad, recorrido, personas y campos personalizados.
  - `boardController.mutate` llama a `syncMirrors` tras cada cambio y guarda los tableros tocados; aplicarlos no dispara otra ronda. Intent `mirrorCard`.
  - Vista: la cara del espejo dice "⧉ Marketing / In Progress" (`mirrorText.ts`, o "Origen en la papelera" / "Origen borrado"); el detalle tiene `MirrorSection` ("También en", "Reflejar en otro tablero").
  - Los recordatorios (#38) avisan una vez por familia. La exportación JSON sale con `mirror: null`, y una copia entre tableros (`copyCardsInto`) no es espejo.

## Comandos

```
npm install
npm run dev        # web en http://localhost:5173
npm run dev:api    # api en http://localhost:3000
npm run lint && npm run typecheck && npm test
npm run build
docker compose up --build   # web :8080, api :3000
npm run start -w @devbord/desktop   # app de escritorio (Electron)
npm run dist -w @devbord/desktop    # instalador del sistema actual (apps/desktop/release)
```

## Skills / MCP en uso

- `ponytail`: cambio mínimo, sin sobre-ingeniería.
- `graphify`: grafo de conocimiento del código (`graphify-out/`, ignorado en git).
- `caveman`: estilo de respuesta en chat. No afecta al código ni a los commits.
- `code-review`, `simplify`: antes de mergear ramas grandes.
- MCP: Claude Docs, Google Drive (disponibles). _Añadir aquí los nuevos con su propósito._
