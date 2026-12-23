/** Renders the pixel confirmation requested through `confirm()` (see ../confirm.ts). */
import { useEffect, useState } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';
import { GUARD_MS, settle, useConfirmStore } from '../confirm';
import { useT } from '../../i18n';

/** Renders the active confirmation, if any. Mount once near the app root. */
export function ConfirmHost() {
  const request = useConfirmStore((s) => s.request);
  const t = useT();
  // The guarded request whose wait is over: any other one still waits.
  const [ready, setReady] = useState<typeof request>(null);
  useEffect(() => {
    if (!request?.guarded) return;
    const timer = setTimeout(() => setReady(request), GUARD_MS);
    return () => clearTimeout(timer);
  }, [request]);
  const guarded = request?.guarded ?? false;
  return (
    <Modal open={request !== null} title={t('common.confirm')} onClose={() => settle(false)}>
      {request && (
        <div className="flex flex-col gap-5">
          <p className="text-[15px] leading-snug break-words whitespace-pre-line">
            {request.message}
          </p>
          <footer className="flex justify-end gap-2">
            <Button
              autoFocus={guarded}
              data-autofocus={guarded || undefined}
              onClick={() => settle(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant={request.danger ? 'danger' : 'primary'}
              autoFocus={!guarded}
              data-autofocus={!guarded || undefined}
              disabled={guarded && ready !== request}
              onClick={() => settle(true)}
            >
              {request.confirmLabel ?? t('common.accept')}
            </Button>
          </footer>
        </div>
      )}
    </Modal>
  );
}
