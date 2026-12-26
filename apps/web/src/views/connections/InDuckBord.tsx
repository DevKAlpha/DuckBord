import { useParams } from 'react-router';
import { Button } from '../../design';
import { useT } from '../../i18n';
import { desktop } from '../../models/desktop';

/**
 * In the side panel of Terminal_Duck, instead of the accounts: they are
 * connected in DuckBord's window and stay there, and work for both.
 */
export function InDuckBord() {
  const { boardId } = useParams();
  const t = useT();
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <p className="text-muted">{t('conn.inDuckBord')}</p>
      <Button
        size="sm"
        variant="primary"
        onClick={() => desktop?.panel?.errand({ do: 'open', boardId: boardId ?? null })}
      >
        {t('conn.openDuckBord')}
      </Button>
    </div>
  );
}
