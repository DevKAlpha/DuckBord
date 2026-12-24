import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  closestCorners,
  defaultDropAnimationSideEffects,
  pointerWithin,
  useSensor,
  useSensors,
  type Collision,
  type CollisionDetection,
  type DropAnimation,
  type Modifier,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { getEventCoordinates } from '@dnd-kit/utilities';
import {
  PROFILE_FEATURES,
  canMirror,
  createCard,
  findCard,
  moveCard,
  type Board,
  type LabelColor,
} from '@devbord/shared';
import { useBoardController } from '../../controllers/boardController';
import { useCursorController } from '../../controllers/cursorController';
import { useCollab } from '../../controllers/collabController';
import {
  cardMatches,
  isFilterActive,
  useBoardFilter,
  useFilters,
} from '../../controllers/filterController';
import { orderedSelection, useSelection } from '../../controllers/selectionController';
import { useColumnFold, useFoldedColumns } from '../../controllers/columnFoldController';
import { useRulesPanel } from '../../controllers/rulesController';
import { useIdentity } from '../../controllers/identityController';
import { useFieldsPanel } from '../../controllers/fieldsController';
import {
  animateLand,
  animateOut,
  flip,
  isMotionLite,
  pixelBurst,
  type FlipPositions,
} from '../../design';
import { RemoteCursors } from '../team/RemoteCursors';
import { useNow } from './useNow';
import './drag.css';
import { CardDetailModal } from './CardDetailModal';
import { cardButtons } from './rules/describeRule';
import { CardFace } from './CardView';
import { ColumnView } from './ColumnView';
import { mirrorSources } from './mirrorText';
import { InboxPanel } from '../components/InboxPanel';
import { useInbox, type Idea } from '../../controllers/inboxController';
import { Composer } from './Composer';
import { SelectionBar } from './SelectionBar';
import { useT } from '../../i18n';

/** `idea`: a loose idea lifted from the inbox (story 44) onto a column. */
type DragKind = 'card' | 'column' | 'idea';
const kindOf = (data: { current?: Record<string, unknown> } | undefined): DragKind | undefined =>
  data?.current?.type as DragKind | undefined;

/**
 * Collision strategy:
 *  - columns: nearest column center (horizontal reorder),
 *  - cards: what is under the pointer, preferring cards over their column.
 *    The column under the pointer is found first and then only its cards are
 *    checked: testing every card on each move read the scroll position of
 *    their containers hundreds of times per frame (story 11).
 *  - between two columns (or above or below them): the column nearest to the
 *    pointer. Columns do not move when cards do, so the answer holds. The
 *    closest card corners flipped between the two columns after each move,
 *    and the card jumped back and forth until React gave up (blank page).
 *  - keyboard drags have no pointer: the closest corners.
 */
const collisionDetection: CollisionDetection = (args) => {
  if (kindOf(args.active.data) === 'column') {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => kindOf(c.data) === 'column'),
    });
  }
  const columns = args.droppableContainers.filter((c) => kindOf(c.data) === 'column');
  const [column] = pointerWithin({ ...args, droppableContainers: columns });
  if (column) {
    const cards = args.droppableContainers.filter(
      (c) =>
        kindOf(c.data) === 'card' &&
        (c.data.current?.sortable as { containerId?: unknown } | undefined)?.containerId ===
          column.id,
    );
    const cardHits = pointerWithin({ ...args, droppableContainers: cards });
    return cardHits.length ? cardHits : [column];
  }
  const pointer = args.pointerCoordinates;
  if (!pointer) return closestCorners(args);
  let nearest: Collision | null = null;
  for (const c of columns) {
    const rect = args.droppableRects.get(c.id);
    if (!rect) continue;
    const distance = Math.abs(rect.left + rect.width / 2 - pointer.x);
    if (!nearest || distance < (nearest.data?.value as number))
      nearest = { id: c.id, data: { droppableContainer: c, value: distance } };
  }
  return nearest ? [nearest] : [];
};

/**
 * Interactive Kanban surface.
 *
 * While a card is dragged we work on a local `draft` copy of the board, so
 * cross-column previews are instant and storage is written only once, on drop.
 */
/** Actions are stable; reading them via getState() avoids subscribing this view to the whole store. */
const ctrl = () => useBoardController.getState();
/** Where the pixel hand holds a lifted card: near its top-left corner (px). */
const GRIP = { x: 8, y: 6 };

/**
 * Drag overlay modifier: wherever the card was grabbed, the lifted card is
 * placed so the hand sits on its top-left corner, like holding a paper card.
 * Keyboard drags have no pointer coordinates and are left untouched.
 */
const holdByCorner: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  const point = activatorEvent && getEventCoordinates(activatorEvent);
  if (!point || !draggingNodeRect) return transform;
  return {
    ...transform,
    x: transform.x + point.x - draggingNodeRect.left - GRIP.x,
    y: transform.y + point.y - draggingNodeRect.top - GRIP.y,
  };
};

/**
 * Drop: the lifted card lands in its slot in 3 quick sprite steps (dnd-kit's
 * default is a 250ms ease glide, which felt slow). None in lite mode.
 */
const DROP: DropAnimation = {
  duration: 120,
  easing: 'steps(3, end)',
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } }),
};

/** Finds a card or column element on the canvas by its FLIP id. */
const flipNode = (id: string) => document.querySelector(`[data-flip-id="${CSS.escape(id)}"]`);

/** The pixel cursor shows the grabbing hand and the destination column during drags. */
const cursor = () => useCursorController.getState();
const selection = () => useSelection.getState();
/** Stable "do nothing" for memoized columns of a watched board. */
const NOOP = () => {};

/** Where a lasso can start: empty board or column background, never on a card or control. */
const NOT_LASSO =
  'li, button, input, textarea, select, a, header, form, label, [contenteditable="true"], [role="button"]';
/** Pointer travel (px) before a press on the background becomes a lasso. */
const LASSO_SLOP = 4;

const intersects = (a: DOMRect, b: { left: number; top: number; right: number; bottom: number }) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** `readOnly`: a watched team board (story 43), shown without anything that edits it. */
export function BoardCanvas({
  board,
  team = false,
  readOnly = false,
}: {
  board: Board;
  team?: boolean;
  readOnly?: boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState<Board | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** Cards moved together with the dragged one (multi-select), in board order. */
  const [group, setGroup] = useState<string[] | null>(null);
  /** The inbox idea being dragged onto a column (story 44). */
  const [idea, setIdea] = useState<Idea | null>(null);
  const inboxOpen = useInbox((s) => s.open);
  // This canvas draws the inbox, inside its drag context, while it is on screen.
  useEffect(() => {
    useInbox.getState().setHosted(true);
    return () => useInbox.getState().setHosted(false);
  }, []);
  /** Lasso rectangle in board-content coordinates (scroll included). */
  const [lasso, setLasso] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const lassoStart = useRef<{ x: number; y: number; base: string[] } | null>(null);
  const now = useNow();
  const boardRef = useRef(board);
  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  // The selection belongs to this board: leaving it (or switching boards) clears it.
  useEffect(() => () => selection().clear(), []);
  // Esc drops the selection, unless a dialog is open (Esc closes that first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) selection().clear();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // FLIP: after every render, cards/columns that moved glide to their new spot and
  // new ones pop in. This animates local actions and teammates' changes alike.
  // Not measured mid-drag (dnd-kit animates the drag itself, and measuring ~100
  // nodes forced a layout on every preview); the drop measures once instead.
  const scrollRef = useRef<HTMLDivElement>(null);
  const positions = useRef<FlipPositions>(new Map());
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || activeId !== null) return;
    if (positions.current.size === 0) {
      // First render: nothing to animate yet. Measuring here forced the whole
      // board's first layout inside React's commit, one long task (story 11).
      // Two frames later the layout is done and the reads are cheap.
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          positions.current = flip(el, positions.current, { animate: false });
        });
      });
      return () => cancelAnimationFrame(frame);
    }
    positions.current = flip(el, positions.current, { animate: true });
  });
  /** Where everything sits right now (the drag preview included): the FLIP starting point. */
  const measure = () => {
    if (scrollRef.current)
      positions.current = flip(scrollRef.current, positions.current, { animate: false });
  };
  const [openCardId, setOpenCardId] = useState<string | null>(null);

  const view = draft ?? board;
  const features = PROFILE_FEATURES[board.profile];

  // A watched board (story 43) has no sensors: nothing can be picked up.
  const noSensors = useSensors();
  const sensors = useSensors(
    // Small distance so a click still opens the card.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    // Long-press on touch so the board can still scroll horizontally.
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Enter is reserved for "open card"; Space picks up and drops.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  /** Column that contains `id`, whether `id` is a column or a card. */
  const columnOf = useCallback(
    (b: Board, id: string) => b.columns.find((c) => c.id === id) ?? findCard(b, id)?.column ?? null,
    [],
  );

  const onDragStart = ({ active }: DragStartEvent) => {
    const id = String(active.id);
    setActiveId(id);
    if (kindOf(active.data) === 'idea') setIdea(active.data.current?.idea as Idea);
    if (kindOf(active.data) === 'card') {
      const ids = selection().ids;
      if (ids.has(id) && ids.size > 1) {
        // Multi-drag: the other selected cards fold into the lifted stack, and
        // the board previews only the dragged one moving.
        const together = orderedSelection(board, ids);
        const others = new Set(together.filter((x) => x !== id));
        setGroup(together);
        setDraft({
          ...board,
          columns: board.columns.map((c) => ({
            ...c,
            cards: c.cards.filter((card) => !others.has(card.id)),
          })),
        });
      } else {
        // Dragging a card outside the selection moves that card alone.
        if (!ids.has(id)) selection().clear();
        setDraft(board);
      }
      cursor().drag(columnOf(board, String(active.id))?.title ?? null);
    } else cursor().drag(null);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (over && kindOf(active.data) === 'idea') {
      cursor().drag(columnOf(board, String(over.id))?.title ?? null);
      return;
    }
    if (!over || kindOf(active.data) !== 'card') return;
    cursor().drag(columnOf(draft ?? board, String(over.id))?.title ?? null);
    setDraft((current) => {
      const b = current ?? board;
      const from = columnOf(b, String(active.id));
      const to = columnOf(b, String(over.id));
      if (!from || !to || from.id === to.id) return current;
      // Hovering a card inserts before it; hovering the column appends.
      const overIndex = to.cards.findIndex((c) => c.id === over.id);
      return moveCard(b, String(active.id), to.id, overIndex === -1 ? to.cards.length : overIndex);
    });
  };

  const reset = () => {
    measure();
    setDraft(null);
    setActiveId(null);
    setGroup(null);
    setIdea(null);
    cursor().endDrag();
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    measure();
    const id = String(active.id);
    if (!over) return reset();

    // An inbox idea becomes a card where it is dropped: before the card under
    // it, or last in the column.
    if (kindOf(active.data) === 'idea') {
      const to = columnOf(board, String(over.id));
      if (to && idea) {
        const at = to.cards.findIndex((c) => c.id === over.id);
        useInbox.getState().send(idea.id, board.id, to.id, at === -1 ? undefined : at);
      }
      return reset();
    }

    if (kindOf(active.data) === 'column') {
      const toIndex = board.columns.findIndex((c) => c.id === over.id);
      if (toIndex !== -1) ctrl().moveColumn(board.id, id, toIndex);
      return reset();
    }

    // Card: resolve the final target from the drop point. The last dragOver may not
    // have fired (fast drags), so a cross-column move can still be pending here.
    let b = draft ?? board;
    const from = columnOf(b, id);
    const to = columnOf(b, String(over.id));
    if (from && to) {
      const overIndex = to.cards.findIndex((c) => c.id === over.id);
      const index =
        overIndex !== -1
          ? overIndex
          : from.id === to.id
            ? (findCard(b, id)?.index ?? 0) // dropped on own column: keep previewed slot
            : to.cards.length; // dropped on another column: append
      b = moveCard(b, id, to.id, index);
      const final = findCard(b, id);
      if (final && group) {
        // The draft column holds the cards that stay plus the dragged one, so
        // its index is the block position once the moved cards are taken out.
        ctrl().moveCards(board.id, group, final.column.id, final.index);
        requestAnimationFrame(() =>
          group.forEach((g) => animateLand(flipNode(g)?.firstElementChild)),
        );
      } else if (final) {
        ctrl().moveCard(board.id, id, final.column.id, final.index);
        // Squash when it lands (after React commits the new position); a card
        // reaching the last column (done) also gets a little burst of gold pixels.
        const done = final.column.id === b.columns.at(-1)?.id && from.id !== to.id;
        requestAnimationFrame(() => {
          const face = flipNode(id)?.querySelector('.kb-card');
          animateLand(flipNode(id)?.firstElementChild);
          if (done) pixelBurst(face, ['#ffd84a', '#ffb02e', 'var(--accent)']);
        });
      }
    }
    reset();
  };

  const activeCard = activeId ? findCard(view, activeId)?.card : undefined;
  const ideaCard = useMemo(() => (idea ? createCard(idea.text) : null), [idea]);
  const openCard = openCardId ? findCard(board, openCardId) : null;
  // Search and filters (story 31): which cards of each column show. The drag
  // logic keeps working on the whole board, so moving a card while filtering
  // lands it where it was dropped among the visible ones.
  const filter = useBoardFilter(board.id);
  const me = useIdentity((s) => s.id);
  // Mirror cards (story 41): where each one comes from (undefined when the board has none).
  const allBoards = useBoardController((s) => s.boards);
  const mirrors = useMemo(() => {
    const sources = mirrorSources(allBoards, board);
    return sources.size ? sources : undefined;
  }, [allBoards, board]);
  const filtering = isFilterActive(filter);
  const visible = useMemo(() => {
    if (!filtering) return null;
    const today = new Date(now);
    return new Map(
      view.columns.map((c) => [
        c.id,
        c.cards.filter((card) => cardMatches(card, filter, board.labels, today, me, board.fields)),
      ]),
    );
  }, [filtering, filter, view.columns, board.labels, now, me, board.fields]);
  const matches = visible ? [...visible.values()].reduce((n, cards) => n + cards.length, 0) : 0;
  /** Columns on screen: all of them, unless empty ones are hidden by the filter. */
  const shownColumns = useMemo(
    () =>
      visible && filter.hideEmpty
        ? view.columns.filter((c) => visible.get(c.id)!.length > 0)
        : view.columns,
    [visible, filter.hideEmpty, view.columns],
  );
  const columnIds = useMemo(() => shownColumns.map((c) => c.id), [shownColumns]);

  // Stable callbacks keep memoized columns/cards from re-rendering on every drag frame.
  const onRename = useCallback(
    (columnId: string, title: string) => ctrl().renameColumn(board.id, columnId, title),
    [board.id],
  );
  const onRemove = useCallback(
    // Animate the column away first, then remove it from the board.
    (columnId: string) =>
      void animateOut(flipNode(`col:${columnId}`)).then(() =>
        ctrl().removeColumn(board.id, columnId),
      ),
    [board.id],
  );
  const onAddCard = useCallback(
    (columnId: string, title: string) => ctrl().addCard(board.id, columnId, title),
    [board.id],
  );
  const onDescribe = useCallback(
    (columnId: string, description: string) =>
      ctrl().setColumnDescription(board.id, columnId, description),
    [board.id],
  );
  /** Ctrl/Cmd+click toggles a card; Shift+click selects from the last clicked one (board order). */
  const onSelectCard = useCallback((cardId: string, mode: 'toggle' | 'range') => {
    if (mode === 'toggle') return selection().toggle(cardId);
    const order = boardRef.current.columns.flatMap((c) => c.cards.map((card) => card.id));
    const { anchor } = selection();
    const from = anchor ? order.indexOf(anchor) : -1;
    const to = order.indexOf(cardId);
    if (from === -1) return selection().toggle(cardId);
    selection().set(order.slice(Math.min(from, to), Math.max(from, to) + 1), true);
  }, []);

  // --- lasso: sweep the background to select every card it touches -------------
  const onLassoDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.pointerType !== 'mouse') return;
    if ((e.target as Element).closest(NOT_LASSO)) return;
    e.preventDefault(); // no text selection while sweeping
    e.currentTarget.setPointerCapture(e.pointerId);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    lassoStart.current = { x: e.clientX, y: e.clientY, base: additive ? [...selection().ids] : [] };
  };

  const onLassoMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = lassoStart.current;
    if (!start) return;
    if (!lasso && Math.hypot(e.clientX - start.x, e.clientY - start.y) < LASSO_SLOP) return;
    const el = e.currentTarget;
    const origin = el.getBoundingClientRect();
    const rect = {
      left: Math.min(start.x, e.clientX),
      top: Math.min(start.y, e.clientY),
      right: Math.max(start.x, e.clientX),
      bottom: Math.max(start.y, e.clientY),
    };
    setLasso({
      x: rect.left - origin.left + el.scrollLeft,
      y: rect.top - origin.top + el.scrollTop,
      w: rect.right - rect.left,
      h: rect.bottom - rect.top,
    });
    const hits = [...el.querySelectorAll<HTMLElement>('li[data-flip-id]')]
      .filter((node) => intersects(node.getBoundingClientRect(), rect))
      .map((node) => node.dataset.flipId!);
    selection().set([...start.base, ...hits]);
  };

  const onLassoUp = () => {
    const start = lassoStart.current;
    if (!start) return;
    lassoStart.current = null;
    // A plain click on the background (no sweep) drops the selection.
    if (!lasso && start.base.length === 0) selection().clear();
    setLasso(null);
  };

  const onWipLimit = useCallback(
    (columnId: string, wipLimit: number | null) => ctrl().setWipLimit(board.id, columnId, wipLimit),
    [board.id],
  );
  const onColor = useCallback(
    (columnId: string, color: LabelColor | null) =>
      ctrl().setColumnColor(board.id, columnId, color),
    [board.id],
  );
  // Folding is a personal view (story 37): it stays in this browser.
  const folded = useFoldedColumns(board.id);
  const anyFolded = board.columns.some((c) => folded.includes(c.id));
  const onFold = useCallback(
    (columnId: string) => useColumnFold.getState().toggle(board.id, columnId),
    [board.id],
  );
  // A new automation that starts on the column (story 36).
  const onAutomate = useCallback(
    (columnId: string) => useRulesPanel.getState().open(board.id, { type: 'entered', columnId }),
    [board.id],
  );
  const columnIdsKey = board.columns.map((c) => c.id).join(',');
  const onFoldAll = useCallback(
    (fold: boolean) =>
      useColumnFold
        .getState()
        .setAll(board.id, fold && columnIdsKey ? columnIdsKey.split(',') : []),
    [board.id, columnIdsKey],
  );

  return (
    <>
      <DndContext
        sensors={readOnly ? noSensors : sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={reset}
        accessibility={{
          screenReaderInstructions: {
            draggable: t('canvas.dragHelp'),
          },
        }}
      >
        <div
          ref={scrollRef}
          className="relative flex h-full snap-x snap-mandatory items-start gap-4 overflow-x-auto px-4 pt-2 pb-6 sm:snap-none"
          // Team boards share the pointer position (content coordinates, scroll included).
          onPointerDown={readOnly ? undefined : onLassoDown}
          onPointerUp={onLassoUp}
          onPointerCancel={onLassoUp}
          onPointerMove={(e) => {
            onLassoMove(e);
            if (!team) return;
            const el = e.currentTarget;
            const rect = el.getBoundingClientRect();
            useCollab.getState().setCursor({
              x: Math.round(e.clientX - rect.left + el.scrollLeft),
              y: Math.round(e.clientY - rect.top + el.scrollTop),
            });
          }}
          onPointerLeave={team ? () => useCollab.getState().setCursor(null) : undefined}
        >
          {team && <RemoteCursors />}
          {filtering && matches === 0 && (
            <p
              role="status"
              className="absolute top-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-line-soft bg-surface px-3 py-2 text-sm shadow-pixel"
            >
              {t('filter.none')}
              <button
                className="font-semibold text-accent hover:underline"
                onClick={() => useFilters.getState().clear(board.id)}
              >
                {t('filter.clear')}
              </button>
            </p>
          )}
          {lasso && (
            <div
              className="board-lasso"
              style={{ left: lasso.x, top: lasso.y, width: lasso.w, height: lasso.h }}
            />
          )}
          <SortableContext items={columnIds} strategy={horizontalListSortingStrategy}>
            {shownColumns.map((column) => (
              <ColumnView
                key={column.id}
                isLastColumn={column.id === view.columns.at(-1)?.id}
                visibleCards={visible?.get(column.id)}
                dimmed={visible?.get(column.id)?.length === 0}
                now={now}
                column={column}
                labels={board.labels}
                members={team ? board.members : undefined}
                fields={board.fields}
                mirrors={mirrors}
                features={features}
                onRename={onRename}
                onRemove={onRemove}
                onAddCard={onAddCard}
                onOpenCard={setOpenCardId}
                onSelectCard={readOnly ? NOOP : onSelectCard}
                onWipLimit={onWipLimit}
                onColor={onColor}
                onFold={onFold}
                onFoldAll={onFoldAll}
                onAutomate={board.github ? undefined : onAutomate}
                folded={folded.includes(column.id)}
                anyFolded={anyFolded}
                onDescribe={onDescribe}
                locked={Boolean(board.github)}
                readOnly={readOnly}
              />
            ))}
          </SortableContext>

          {!readOnly && (
            <div className="w-[min(300px,85vw)] shrink-0 snap-start">
              {board.github ? (
                // Columns are the Project's Status options, edited on GitHub.
                <a
                  href={board.github.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-xl border border-dashed border-line p-3 text-sm text-muted hover:text-ink"
                >
                  {t('canvas.githubColumns')}
                </a>
              ) : (
                <Composer
                  triggerLabel={t('canvas.addColumn')}
                  placeholder={t('column.name')}
                  submitLabel={t('canvas.createColumn')}
                  // Same limit as renaming a column (ColumnSchema.title).
                  maxLength={60}
                  onSubmit={(title) => ctrl().addColumn(board.id, title)}
                />
              )}
            </div>
          )}
        </div>

        <DragOverlay modifiers={[holdByCorner]} dropAnimation={isMotionLite() ? null : DROP}>
          {activeCard && (
            <div
              className="drag-jitter relative"
              style={{
                ['--grip-x' as string]: `${GRIP.x}px`,
                ['--grip-y' as string]: `${GRIP.y}px`,
              }}
            >
              {/* Several cards: sheets fanned out behind, and how many are travelling. */}
              {group && group.length > 1 && (
                <>
                  <div
                    className="drag-stack pixel-box"
                    style={{ transform: 'translate(8px, 8px) rotate(5deg)' }}
                  />
                  {group.length > 2 && (
                    <div
                      className="drag-stack pixel-box"
                      style={{ transform: 'translate(4px, 4px) rotate(3.5deg)' }}
                    />
                  )}
                  <span className="drag-count">{group.length}</span>
                </>
              )}
              <div className="kb-card-lifted relative">
                <CardFace
                  card={activeCard}
                  labels={board.labels}
                  features={features}
                  members={team ? board.members : undefined}
                  fields={board.fields}
                  mirrorOf={mirrors?.get(activeCard.id)}
                  overlay
                />
              </div>
            </div>
          )}
          {ideaCard && (
            // An inbox idea travels as the card it is about to become.
            <div
              className="drag-jitter relative"
              style={{
                ['--grip-x' as string]: `${GRIP.x}px`,
                ['--grip-y' as string]: `${GRIP.y}px`,
              }}
            >
              <div className="kb-card-lifted relative w-72">
                <CardFace card={ideaCard} labels={[]} features={features} overlay />
              </div>
            </div>
          )}
        </DragOverlay>
        {/* The inbox (story 44): in this drag context, so ideas drop onto columns. */}
        {inboxOpen && createPortal(<InboxPanel draggable />, document.body)}
      </DndContext>

      {!readOnly && <SelectionBar board={board} />}
      <CardDetailModal
        boardId={board.id}
        card={openCard?.card ?? null}
        columnTitle={openCard?.column.title}
        labels={board.labels}
        features={features}
        board={board.github ? board : undefined}
        columns={board.columns}
        team={team}
        onComment={(cardId, text) => ctrl().addComment(board.id, cardId, text)}
        onRemoveComment={(cardId, commentId) => ctrl().removeComment(board.id, cardId, commentId)}
        buttons={cardButtons(board)}
        members={team ? board.members : undefined}
        me={me}
        customFields={board.github ? undefined : board.fields}
        onManageFields={board.github ? undefined : () => useFieldsPanel.getState().open(board.id)}
        mirrorBoardId={canMirror(board) ? board.id : undefined}
        onButton={(cardId, ruleId, patch) => ctrl().runButton(board.id, cardId, ruleId, patch)}
        readOnly={readOnly}
        onClose={() => setOpenCardId(null)}
        onSave={(cardId, patch, ai) => ctrl().updateCard(board.id, cardId, patch, ai)}
        onDelete={(cardId) =>
          void animateOut(flipNode(cardId)).then(() => ctrl().removeCard(board.id, cardId))
        }
      />
    </>
  );
}
