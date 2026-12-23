/**
 * Where `duckbord web pair` brings the person: asks whether the AI agents of
 * this computer may use the boards of this browser. The key comes in the
 * address, after the # (it never leaves the browser), and is taken out of it
 * and of the history at once.
 */
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { isHex32 } from '../../controllers/agents/handshake';
import { acceptPairing, isPaired, unpair } from '../../controllers/agents/webLink';
import { Button } from '../../design';
import { useT } from '../../i18n';
import { desktop } from '../../models/desktop';

export function AgentPairPage() {
  const t = useT();
  const navigate = useNavigate();
  const { key: inAddress } = useParams();
  const [key] = useState(inAddress);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (inAddress) void navigate('/agents', { replace: true });
  }, [inAddress, navigate]);

  const home = () => void navigate('/');
  const valid = isHex32(key) && !desktop;
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <h1 className="font-pixel text-2xl">{t('agents.pairTitle')}</h1>
      {done ? (
        <p role="status">{t('agents.pairDone')}</p>
      ) : (
        <p>{t(valid ? 'agents.pairAsk' : isPaired() ? 'agents.paired' : 'agents.pairHow')}</p>
      )}
      <footer className="flex flex-wrap gap-2">
        <Button onClick={home}>{t(valid && !done ? 'common.cancel' : 'agents.goBoards')}</Button>
        {valid && !done && (
          <Button
            variant="primary"
            onClick={() => {
              acceptPairing(key);
              setDone(true);
            }}
          >
            {t('agents.pairAccept')}
          </Button>
        )}
        {!valid && isPaired() && (
          <Button
            variant="danger"
            onClick={() => {
              unpair();
              home();
            }}
          >
            {t('agents.unpair')}
          </Button>
        )}
      </footer>
    </main>
  );
}
