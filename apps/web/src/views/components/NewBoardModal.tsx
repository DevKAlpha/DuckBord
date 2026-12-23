import { useState } from 'react';
import type { BoardMode, BoardSkin, Profile } from '@devbord/shared';
import { Button, Field, Input, Modal, confirm } from '../../design';
import { useBoardController } from '../../controllers/boardController';
import { usePreferences } from '../../controllers/preferencesController';
import { useTemplates } from '../../controllers/templatesController';
import {
  buildBoardFromTemplate,
  getTemplate,
  templatesFor,
  type BoardTemplate,
} from '../../templates';
import { useT } from '../../i18n';
import { ModePicker, ProfilePicker, SkinPicker, TemplatePicker } from './Pickers';
import { AiBoardPlanner } from './AiBoardPlanner';
import { boardFromPlan, type BoardPlan } from '../../controllers/aiController';

export interface NewBoardModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (boardId: string) => void;
}

/**
 * Board creation: personal or team, profile, template, then the look and the
 * name (required) at the bottom. Sensible defaults everywhere else.
 */
export function NewBoardModal({ open, onClose, onCreated }: NewBoardModalProps) {
  const t = useT();
  return (
    <Modal open={open} title={t('newBoard.title')} onClose={onClose}>
      {/* Mounted only while open, so every opening starts from fresh defaults. */}
      {open && <NewBoardForm onClose={onClose} onCreated={onCreated} />}
    </Modal>
  );
}

function NewBoardForm({ onClose, onCreated }: Omit<NewBoardModalProps, 'open'>) {
  const addBoard = useBoardController((s) => s.addBoard);
  const t = useT();
  const preferred = usePreferences((s) => s.profile);
  // Saved templates (story 45): the person's own, shown first.
  const mine = useTemplates((s) => s.templates);
  const [profile, setProfile] = useState<Profile>(preferred);
  const [templateId, setTemplateId] = useState(templatesFor(preferred)[0]!.id);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<BoardMode>('personal');
  const [skin, setSkin] = useState<BoardSkin>('default');
  const [error, setError] = useState<string | null>(null);
  // An AI proposal under review (story 46) replaces the templates until discarded.
  const [proposal, setProposal] = useState<BoardPlan | null>(null);
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const takeProposal = (plan: BoardPlan | null) => {
    setProposal(plan);
    if (plan && !name.trim()) setName(plan.name);
  };
  // A template with its own style (content creators: Sencillo) switches the
  // style picker too, so the form shows the board that will be created.
  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const picked = mine.find((tpl) => tpl.id === id) ?? getTemplate(id);
    if (picked?.lockedProfile) setProfile(picked.profile);
  };

  const changeProfile = (p: Profile) => {
    setProfile(p);
    // A proposal is made for one style: another style needs a new one.
    setProposal(null);
    pickTemplate(templatesFor(p)[0]!.id);
  };
  const template = mine.find((tpl) => tpl.id === templateId) ?? getTemplate(templateId);
  const removeMine = (tpl: BoardTemplate) =>
    void confirm(t('newBoard.removeTemplateConfirm', { name: tpl.name }), {
      confirmLabel: t('common.delete'),
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      useTemplates.getState().remove(tpl.id);
      if (templateId === tpl.id) pickTemplate(templatesFor(profile)[0]!.id);
    });

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!template || !name.trim()) return;
        try {
          const options = { name, profile, mode, skin };
          const board = await addBoard(
            proposal
              ? boardFromPlan(
                  { ...proposal, cards: proposal.cards.filter((_, i) => !skipped.has(i)) },
                  options,
                )
              : buildBoardFromTemplate(template, options),
          );
          onClose();
          onCreated(board.id);
        } catch (err) {
          // e.g. BoardLimitError: its message says what to do.
          setError(err instanceof Error ? err.message : t('newBoard.error'));
        }
      }}
    >
      <h3 className="-mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
        {t('newBoard.forWhom')}
      </h3>
      <ModePicker value={mode} onChange={setMode} />
      <h3 className="-mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
        {t('newBoard.style')}
      </h3>
      <ProfilePicker value={profile} onChange={changeProfile} />
      <AiBoardPlanner
        profile={profile}
        proposal={proposal}
        skipped={skipped}
        onProposal={takeProposal}
        onSkipped={setSkipped}
      />
      {!proposal && mine.length > 0 && (
        <>
          <h3 className="-mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
            {t('newBoard.mine')}
          </h3>
          <TemplatePicker
            templates={mine}
            value={templateId}
            onChange={pickTemplate}
            onRemove={removeMine}
          />
        </>
      )}
      {!proposal && (
        <>
          <h3 className="-mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
            {t('newBoard.template')}
          </h3>
          <TemplatePicker
            templates={templatesFor(profile)}
            value={templateId}
            onChange={pickTemplate}
          />
        </>
      )}
      <h3 className="-mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
        {t('newBoard.skin')}
      </h3>
      <SkinPicker value={skin} onChange={setSkin} />
      <Field label={t('newBoard.name')} htmlFor="board-name">
        <Input
          id="board-name"
          required
          maxLength={80}
          placeholder={t('newBoard.placeholder', {
            name: proposal?.name ?? template?.name ?? t('newBoard.defaultName'),
          })}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          {t('newBoard.create')}
        </Button>
      </div>
    </form>
  );
}
