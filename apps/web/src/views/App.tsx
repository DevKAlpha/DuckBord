import { useEffect } from 'react';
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
import { followViews } from '../controllers/viewsController';
import { AgentPairPage } from './pages/AgentPairPage';
import { BoardPage } from './pages/BoardPage';
import { BoardsPage } from './pages/BoardsPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { JoinPage } from './pages/JoinPage';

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
        if (gone) return;
        followViews();
        closeDoor = openAgentDoor();
      });
    // Say hello to the lobby: every open DuckBord is a duck on the home page.
    // Not when an agent started DuckBord with no window: nobody is there. Nor in
    // the panel of Terminal_Duck: DuckBord's window is one duck already.
    const greet = () => void useLobby.getState().start();
    if (desktop?.agents?.background) desktop.agents.onShown(greet);
    else if (!desktop?.panel) greet();
    // Public calendar links follow their boards (story 50).
    const stopFeeds = desktop?.panel ? () => {} : watchCalendarFeeds();
    // Adapt animations to the machine, and keep drags smooth.
    const stopMotion = watchMotion();
    return () => {
      gone = true;
      closeDoor();
      stopFeeds();
      stopMotion();
    };
  }, []);

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="grid h-full place-items-center font-pixel text-muted" role="status">
        {t('common.loading')}
      </div>
    );
  }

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
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/welcome" element={<OnboardingPage />} />
        <Route path="/b/:boardId" element={<BoardPage />} />
        <Route path="/join/:boardId/:key" element={<JoinPage />} />
        <Route path="/watch/:boardId/:key" element={<JoinPage watch />} />
        <Route path="/agents/:key?" element={<AgentPairPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}
