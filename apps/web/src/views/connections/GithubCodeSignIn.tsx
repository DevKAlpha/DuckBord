/**
 * Sign-in by code (desktop app, story 19): GitHub's Device Flow. The user
 * types the code at github.com/login/device, in their own browser and with
 * their own account; DuckBord never sees their password. Shown while
 * githubController has a code waiting; nothing otherwise.
 */
import { useEffect } from 'react';
import { Button, PixelIcon } from '../../design';
import { useGithub } from '../../controllers/githubController';
import { useT } from '../../i18n';

export function GithubCodeSignIn() {
  const device = useGithub((st) => st.device);
  const t = useT();
  // Closing the window gives up the sign-in: no code left waiting unseen.
  useEffect(
    () => () => {
      if (useGithub.getState().device) useGithub.getState().cancelSignIn();
    },
    [],
  );
  if (!device) return null;
  return (
    <div className="flex w-full flex-col items-start gap-2 rounded-xl border border-line bg-card p-3">
      <p className="text-sm text-muted">{t('github.codeIntro')}</p>
      <output className="font-mono text-2xl font-bold tracking-widest text-ink select-all">
        {device.userCode}
      </output>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            // Copy first: the browser takes the focus when it opens.
            void navigator.clipboard.writeText(device.userCode).catch(() => undefined);
            window.open(device.verificationUri, '_blank', 'noopener');
          }}
        >
          <PixelIcon name="link" />
          {t('github.codeOpen')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => useGithub.getState().cancelSignIn()}>
          {t('common.cancel')}
        </Button>
      </div>
      <p className="text-xs text-faint" aria-live="polite">
        {t('github.codeWaiting')}
      </p>
    </div>
  );
}
