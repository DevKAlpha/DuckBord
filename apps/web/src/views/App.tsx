import { Suspense, lazy, useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router';
import { openAgentDoor } from '../controllers/agents/door';
import { useBoardController } from '../controllers/boardController';
import { useLobby } from '../controllers/lobbyController';
import { watchMotion } from '../controllers/motionController';
import { watchCalendarFeeds } from '../controllers/calendarFeedController';
import { usePreferences } from '../controllers/preferencesController';
import { ConfirmHost } from '../design';
import { useT } from '../i18n';
import { desktop } from '../models/desktop';
import { SpellAssist } from './components/SpellAssist';
import { PixelCursor } from './cursor/PixelCursor';
import { AgentPairPage } from './pages/AgentPairPage';
import { BoardsPage } from './pages/BoardsPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { JoinPage } from './pages/JoinPage';

/**
 * The board screen (and the board views, drag and drop, connections) is its own
 * chunk (story 11): the start screen no longer downloads and runs it first.
 * It is fetched in the background once the start screen is up, so opening a
 * board does not wait for the network.
 */
const loadBoardPage = () => import('./pages/BoardPage');
const BoardPage = lazy(() => loadBoardPage().then((m) => ({ default: m.BoardPage })));
const PREFETCH_AFTER_MS = 2000;

/** First-time visitors with no boards land on onboarding instead of an empty home. */
function HomeRoute() {
  const onboarded = usePreferences((s) => s.onboarded);
  const hasBoards = useBoardController((s) => s.boards.length > 0);
  return onboarded || hasBoards ? <BoardsPage /> : <Navigate to="/welcome" replace />;
}

/**
 * Root view: loads data once, then routes.
 * HashRouter is deliberate: GitHub Pages cannot rewrite deep links to
 * index.html, so `/#/b/123` survives a reload where `/b/123` would 404.
 */
export function App() {
  const status = useBoardController((s) => s.status);
  const error = useBoardController((s) => s.error);
  const t = useT();

  useEffect(() => {
    // AI agents are answered once the boards are there (DuckBord_MCP).
    let closeDoor = () => {};
    let gone = false;
    void useBoardController
      .getState()
      .load()
      .then(() => {
        if (!gone) closeDoor = openAgentDoor();
      });
    // Say hello to the lobby: every open DuckBord is a duck on the home page.
    // Not when an agent started DuckBord with no window: nobody is there.
    const greet = () => void useLobby.getState().start();
    if (desktop?.agents?.background) desktop.agents.onShown(greet);
    else greet();
    // Public calendar links follow their boards (story 50).
    const stopFeeds = watchCalendarFeeds();
    // Adapt animations to the machine, and keep drags smooth.
    const stopMotion = watchMotion();
    return () => {
      gone = true;
      closeDoor();
      stopFeeds();
      stopMotion();
    };
  }, []);

  const ready = status !== 'idle' && status !== 'loading';
  useEffect(() => {
    if (!ready) return;
    // A failed prefetch is harmless: opening a board fetches it again.
    const timer = window.setTimeout(() => loadBoardPage().catch(() => {}), PREFETCH_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const loading = (
    <div className="grid h-full place-items-center font-pixel text-muted" role="status">
      {t('common.loading')}
    </div>
  );
  if (!ready) return loading;

  return (
    <HashRouter>
      <PixelCursor />
      <SpellAssist />
      <ConfirmHost />
      {error && (
        <div role="alert" className="bg-danger px-4 py-2 text-center text-sm text-white">
          {error}
        </div>
      )}
      <Suspense fallback={loading}>
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          <Route path="/welcome" element={<OnboardingPage />} />
          <Route path="/b/:boardId" element={<BoardPage />} />
          <Route path="/join/:boardId/:key" element={<JoinPage />} />
          <Route path="/watch/:boardId/:key" element={<JoinPage watch />} />
          <Route path="/agents/:key?" element={<AgentPairPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </HashRouter>
  );
}
