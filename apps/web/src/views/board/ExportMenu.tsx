import { useEffect, useRef, useState } from 'react';
import type { Board } from '@devbord/shared';
import { Button, PixelIcon } from '../../design';
import { boardFileName } from '../../models/boardFile';
import { downloadBoardJson } from './downloadBoard';
import { downloadBlob, renderBoardPng } from './exportPng';
import { SaveTemplateModal } from './SaveTemplateModal';
import { useT } from '../../i18n';

/**
 * "Exportar" button with a small menu: JSON (re-importable), PNG (image), or
 * a template of the board for new ones (story 45).
 */
export function ExportMenu({
  board,
  compact = false,
}: {
  board: Board;
  /** Icon only (laptops): the name is the label and the cursor hint. */
  compact?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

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

  const exportJson = () => {
    downloadBoardJson(board);
    setOpen(false);
  };

  const exportPng = async () => {
    setBusy(true);
    try {
      downloadBlob(await renderBoardPng(board), boardFileName(board, 'png'));
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  const item =
    'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-surface-3/70';

  return (
    <>
      <div ref={ref} className="relative">
        <Button
          size="sm"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={compact ? t('export.title') : undefined}
          data-cursor-hint={compact ? t('export.title') : undefined}
          onClick={() => setOpen((o) => !o)}
        >
          <PixelIcon name="download" />
          {!compact && t('export.title')}
        </Button>
        {open && (
          <div
            role="menu"
            className="absolute right-0 z-30 mt-1.5 flex w-52 animate-pixel-pop flex-col rounded-xl border border-line-soft bg-surface p-1 shadow-lift"
          >
            <button role="menuitem" className={item} onClick={exportJson}>
              <PixelIcon name="text" /> {t('export.json')}
            </button>
            <button
              role="menuitem"
              className={item}
              disabled={busy}
              onClick={() => void exportPng()}
            >
              <PixelIcon name="board" /> {busy ? t('export.busy') : t('export.png')}
            </button>
            <button
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                setSaving(true);
              }}
            >
              <PixelIcon name="star" /> {t('templates.save')}
            </button>
          </div>
        )}
      </div>
      <SaveTemplateModal board={board} open={saving} onClose={() => setSaving(false)} />
    </>
  );
}
