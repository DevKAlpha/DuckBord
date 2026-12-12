import { useEffect, useRef, useState } from 'react';
import { isObserver, type Board } from '@devbord/shared';
import { Button, Input, PixelIcon, confirm, cx } from '../../design';
import { inviteLink, useCollab, watchLink } from '../../controllers/collabController';
import { useIdentity } from '../../controllers/identityController';
import { useT } from '../../i18n';

const STATUS_TEXT = {
  idle: 'team.offline',
  connecting: 'common.connecting',
  online: 'team.live',
  alone: 'team.alone',
} as const;

/**
 * Pixel avatar: the person's initial on their cursor color. `small` fits a
 * card's meta row; `viewer` adds an eye for someone who only watches (story 43).
 */
export function Avatar({
  name,
  color,
  title,
  small = false,
  viewer = false,
}: {
  name: string;
  color: string;
  title?: string;
  small?: boolean;
  viewer?: boolean;
}) {
  return (
    <span
      title={title ?? name}
      className={cx(
        'relative grid shrink-0 place-items-center rounded-md border-surface font-pixel font-bold text-white',
        small ? 'size-5 border text-[10px]' : 'size-7 border-2 text-xs shadow-card',
      )}
      style={{ background: color }}
    >
      {(name.trim()[0] ?? '?').toUpperCase()}
      {viewer && (
        <PixelIcon
          name="eye"
          size={12}
          className="absolute -right-1 -bottom-1 rounded-[2px] bg-surface text-ink"
        />
      )}
    </span>
  );
}

/**
 * Team header: live status, who is here (avatars) and the links. Editors get
 * an "Invitar" menu: a link to edit, a read-only one to watch, and new links
 * that leave out whoever had the old ones (story 43). Rendered only for team
 * boards.
 */
export function TeamBar({ board }: { board: Board }) {
  const status = useCollab((s) => s.status);
  const peers = useCollab((s) => s.peers);
  const me = useIdentity();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<'edit' | 'watch' | null>(null);
  const [manual, setManual] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  const others = Object.entries(peers);
  const watching = isObserver(board);

  // Close on outside click or Escape, like a native menu.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const copy = async (kind: 'edit' | 'watch') => {
    setOpen(false);
    const link = kind === 'edit' ? inviteLink(board) : await watchLink(board);
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard blocked (permissions / insecure context): show the link to copy by hand.
      setManual(link);
    }
  };

  const rotate = () => {
    setOpen(false);
    void confirm(t('team.rotateConfirm'), { confirmLabel: t('team.rotate') }).then(
      (ok) => ok && void useCollab.getState().rotate(board.id),
    );
  };

  const item =
    'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-surface-3/70';

  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex items-center gap-1.5 text-xs text-muted" role="status">
        <span
          aria-hidden
          className={cx(
            'size-2 rounded-[2px]',
            status === 'online' ? 'animate-pulse' : status === 'connecting' ? 'opacity-50' : '',
          )}
          style={{
            background:
              status === 'online'
                ? 'var(--label-green-ink)'
                : status === 'alone'
                  ? 'var(--label-yellow-ink)'
                  : 'var(--faint)',
          }}
        />
        {t(STATUS_TEXT[status])}
      </span>

      <span className="flex -space-x-1.5" aria-label={t.n('team.people', others.length + 1)}>
        <Avatar
          name={me.name || t('team.you')}
          color={me.color}
          title={t('team.meTitle', { name: me.name || t('team.you') })}
          viewer={watching}
        />
        {others.map(([id, p]) => (
          <Avatar
            key={id}
            name={p.name}
            color={p.color}
            title={p.viewer ? t('team.viewer', { name: p.name }) : undefined}
            viewer={p.viewer}
          />
        ))}
      </span>

      {!watching && (
        <div ref={ref} className="relative">
          <Button
            size="sm"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <PixelIcon name="link" />
            {copied ? t('team.copied') : t('team.invite')}
          </Button>
          {open && (
            <div
              role="menu"
              className="absolute right-0 z-30 mt-1.5 flex w-60 animate-pixel-pop flex-col rounded-xl border border-line-soft bg-surface p-1 shadow-lift"
            >
              <button role="menuitem" className={item} onClick={() => void copy('edit')}>
                <PixelIcon name="edit" /> {t('team.inviteEdit')}
              </button>
              <button role="menuitem" className={item} onClick={() => void copy('watch')}>
                <PixelIcon name="eye" /> {t('team.inviteWatch')}
              </button>
              <button role="menuitem" className={item} onClick={rotate}>
                <PixelIcon name="iteration" /> {t('team.rotate')}
              </button>
            </div>
          )}
        </div>
      )}
      {manual && (
        <Input
          readOnly
          autoFocus
          aria-label={t('team.inviteLink')}
          className="h-8 w-56 text-xs"
          value={manual}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => setManual(null)}
        />
      )}
    </div>
  );
}
