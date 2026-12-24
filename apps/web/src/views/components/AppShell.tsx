import { Suspense, lazy, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Button, IconButton, PixelIcon } from '../../design';
import { useInbox } from '../../controllers/inboxController';
import { useColorblind } from '../../controllers/colorblindController';
import { useMotion } from '../../controllers/motionController';
import { useSpelling } from '../../controllers/spellingController';
import { useThemeController } from '../../controllers/themeController';
import { useT } from '../../i18n';
import { LanguageMenu } from './LanguageMenu';
import { Logo } from './Logo';
import { ReminderToasts } from './ReminderToasts';

/** Loaded when first opened (story 11): it brings drag and drop, which the start screen does not need. */
const InboxPanel = lazy(() => import('./InboxPanel').then((m) => ({ default: m.InboxPanel })));

/**
 * Animations on or reduced. For machines where DuckBord feels heavy: lite mode
 * keeps every state visible but drops the decorative loops.
 */
function MotionToggle() {
  const lite = useMotion((s) => s.lite);
  const toggle = useMotion((s) => s.toggle);
  const t = useT();
  return (
    <IconButton
      icon="motion"
      label={lite ? t('shell.motionOn') : t('shell.motionOff')}
      aria-pressed={!lite}
      className={lite ? 'text-faint' : 'text-accent'}
      onClick={toggle}
    />
  );
}

/**
 * Autocorrect on or off (story 26). Not on touch-only devices: there the
 * phone keyboard corrects, and DuckBord's own autocorrect stays off.
 */
function SpellToggle() {
  const enabled = useSpelling((s) => s.enabled);
  const toggle = useSpelling((s) => s.toggle);
  const t = useT();
  if (typeof matchMedia === 'function' && !matchMedia('(any-pointer: fine)').matches) return null;
  return (
    <IconButton
      icon="spell"
      label={enabled ? t('shell.spellOff') : t('shell.spellOn')}
      aria-pressed={enabled}
      className={enabled ? 'text-accent' : 'text-faint'}
      onClick={toggle}
    />
  );
}

/**
 * Colorblind mode (story 49): label colors also carry a pattern, so nothing
 * depends on telling colors apart.
 */
function ColorblindToggle() {
  const on = useColorblind((s) => s.on);
  const toggle = useColorblind((s) => s.toggle);
  const t = useT();
  return (
    <IconButton
      icon="pattern"
      label={on ? t('shell.colorblindOff') : t('shell.colorblindOn')}
      aria-pressed={on}
      className={on ? 'text-accent' : 'text-faint'}
      onClick={toggle}
    />
  );
}

/**
 * Light or dark. Hidden on a seasonal skin: those have one fixed look.
 */
function ThemeToggle() {
  const mode = useThemeController((s) => s.mode);
  const skin = useThemeController((s) => s.skin);
  const toggle = useThemeController((s) => s.toggleMode);
  const t = useT();
  if (skin !== 'default') return null;
  return (
    <IconButton
      icon={mode === 'dark' ? 'sun' : 'moon'}
      label={mode === 'dark' ? t('shell.themeLight') : t('shell.themeDark')}
      onClick={toggle}
    />
  );
}

/**
 * The inbox of loose ideas (story 44), on every page: the count says how many
 * wait to be sorted into a board.
 */
function InboxButton() {
  const count = useInbox((s) => s.ideas.length);
  const open = useInbox((s) => s.open);
  const t = useT();
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-pressed={open}
      aria-label={`${t('inbox.title')}: ${t.n('inbox.count', count)}`}
      onClick={() => useInbox.getState().toggle()}
    >
      <PixelIcon name="inbox" />
      <span className="tabular-nums">{count}</span>
    </Button>
  );
}

/**
 * Application frame: a slim translucent top bar (logo + appearance toggles)
 * above the page content. No sidebar on purpose: the board gets the full
 * width and nothing competes with it for attention.
 */
export function AppShell({ children }: { children: ReactNode }) {
  // A board canvas draws the inbox itself, inside its drag context (ideas drop on columns).
  const inbox = useInbox((s) => s.open && !s.hosted);
  const t = useT();
  return (
    <div className="app-shell flex h-full flex-col bg-surface">
      <header className="sticky top-0 z-20 shrink-0 border-b border-line-soft bg-surface/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-4 sm:gap-3">
          {/* The logo is the way home: always back to the start screen (board list). */}
          <NavLink to="/" aria-label={t('shell.home')}>
            <Logo compact />
          </NavLink>
          <span className="flex-1" />
          <InboxButton />
          <LanguageMenu />
          <SpellToggle />
          <ColorblindToggle />
          <MotionToggle />
          <ThemeToggle />
        </div>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      <ReminderToasts />
      {inbox && (
        <Suspense fallback={null}>
          <InboxPanel />
        </Suspense>
      )}
    </div>
  );
}
