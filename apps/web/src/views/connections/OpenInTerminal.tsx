import { useEffect, useState } from 'react';
import { terminalLink, type Card } from '@devbord/shared';
import { Button } from '../../design';
import { isPaired } from '../../controllers/agents/webLink';
import { useT } from '../../i18n';
import { desktop } from '../../models/desktop';

/**
 * Works on a card in Terminal_Duck: it opens the project linked to the board, or
 * the one with its GitHub repository, with the person's agent ready. In a browser, only when it is paired with the
 * agents of this computer: a page cannot know what is installed.
 */
export function OpenInTerminal({ boardId, card }: { boardId: string; card: Card }) {
  const t = useT();
  const [here, setHere] = useState(() => !desktop && isPaired());
  useEffect(() => {
    let gone = false;
    void desktop?.terminal.installed().then((yes) => {
      if (!gone) setHere(yes);
    });
    return () => {
      gone = true;
    };
  }, []);
  const ref = String(card.number ?? card.id);
  const link = terminalLink(boardId, ref, !desktop);
  if (!here || !link) return null;
  return (
    <Button
      variant="ghost"
      title={t('cardDetail.openInTerminalHint')}
      onClick={() => {
        if (desktop) desktop.terminal.openCard(boardId, ref);
        else location.assign(link);
      }}
    >
      {t('cardDetail.openInTerminal')}
    </Button>
  );
}
