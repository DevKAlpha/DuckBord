/**
 * DuckBord on screen twice on the same computer: in its window and in the side
 * panel of Terminal_Duck. Both run this app on the same database, and here is
 * how each one follows the other, and what the panel leaves to the window: the
 * accounts of the person, which never go to the panel.
 *
 * The desktop app carries the messages (apps/desktop/src/views.ts, panel.ts).
 */
import type { AgentAnswer, GithubOp, PanelErrand, ViewChange } from '@devbord/shared';
import { boardRepository } from '../models/repositories';
import { desktop } from '../models/desktop';
import { allSettings, receiveSetting } from '../models/settings';
import { useBoardController } from './boardController';
import { useCollab } from './collabController';
import { tellSlack, type CardsMoved } from './connectionsController';
import { githubLink, receiveGithub, useGithub } from './githubController';
import { useSketch } from './sketchController';

/** The other view saved or deleted a board. */
async function followBoard(id: string) {
  const { boards, readAgain } = useBoardController.getState();
  const stored = await boardRepository.get(id);
  if (!stored) {
    // Before the page leaves it: it would save its whiteboard again.
    if (useSketch.getState().boardId === id) await useSketch.getState().forget(id);
    if (useCollab.getState().boardId === id) await useCollab.getState().forget(id);
    return readAgain(id);
  }
  if (useCollab.getState().boardId !== id) return readAgain(id);
  // A team board on screen follows its document, which merges the changes of
  // everybody (followDoc). New links are not in it: they are a new room.
  if (stored.shareKey === boards.find((b) => b.id === id)?.shareKey) return;
  await readAgain(id);
  useCollab.getState().close();
  await useCollab.getState().open(stored);
}

/** The other view saved a document: what this one has on screen takes it in. */
async function followDoc(key: string) {
  const { boardId, book } = useSketch.getState();
  const { boardId: team, doc: teamDoc } = useCollab.getState();
  const doc = key === `sketch:${boardId}` ? book?.doc : key === team ? teamDoc : null;
  if (!doc) return;
  const [{ docStore }, Yjs] = await Promise.all([
    import('../models/collab/docStore'),
    import('yjs'),
  ]);
  const state = await docStore.get(key);
  if (state && !doc.isDestroyed) Yjs.applyUpdate(doc, state, 'view');
}

function follow(change: ViewChange) {
  const done =
    change.kind === 'board'
      ? followBoard(change.id)
      : change.kind === 'doc'
        ? followDoc(change.key)
        : change.kind === 'setting'
          ? receiveSetting(change.key, change.value)
          : receiveGithub(change.state);
  void Promise.resolve(done).catch((e: unknown) =>
    console.error('[devbord] A change of the other view was missed', e),
  );
}

/** Follows the other view, once the boards are loaded. Does nothing in a browser. */
export function followViews() {
  desktop?.views.onChange(follow);
}

/** Stops keeping up the board the panel shows. */
let stopWatching = () => {};

function run(errand: PanelErrand) {
  switch (errand.do) {
    case 'open':
      if (errand.boardId) location.hash = `#/b/${encodeURIComponent(errand.boardId)}`;
      return desktop?.agents.show();
    case 'github': {
      const board = useBoardController.getState().boards.find((b) => b.id === errand.boardId);
      return board && useGithub.getState().send(board, errand.ops as GithubOp[]);
    }
    case 'watch':
      stopWatching();
      stopWatching = errand.boardId ? useGithub.getState().watch(errand.boardId) : () => {};
      return;
    case 'refresh':
      return useGithub.getState().refresh(errand.boardId);
    case 'moved':
      return tellSlack(errand.boardId, errand.move as CardsMoved);
  }
}

/** What the panel needs from the window. Only the desktop app asks. */
export function answerPanel(name: string, args: unknown): AgentAnswer {
  if (name === 'start')
    return { ok: true, text: '', data: { settings: allSettings(), github: githubLink() } };
  void run(args as PanelErrand);
  return { ok: true, text: '' };
}
