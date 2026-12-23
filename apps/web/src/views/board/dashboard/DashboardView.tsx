/**
 * Dashboard of a board (story 35): a few numbers, cards by column, label,
 * type and due date, and the burndown of a sprint with its story points. It
 * complements the "Recorrido" (journey) diagram.
 *
 * - The board filter (story 31) scopes everything here, so numbers agree.
 * - Bar charts are tables (a row per bar, its number at the tip): screen
 *   readers and the eye read the same values.
 * - The burndown has a crosshair (pointer or arrow keys) and a table view.
 *   Its dates come from sprints.ts in shared: saved here, a GitHub iteration,
 *   or worked out from the cards.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  PROFILE_FEATURES,
  SPRINT_MAX_DAYS,
  burndown,
  currentSprint,
  daysBetween,
  localDay,
  sprintNames,
  sprintWindow,
  type Board,
  type Card,
  type LabelColor,
} from '@devbord/shared';
import { Button, Input, cx } from '../../../design';
import { useBoardController } from '../../../controllers/boardController';
import { cardMatches, isFilterActive, useBoardFilter } from '../../../controllers/filterController';
import { useIdentity } from '../../../controllers/identityController';
import { useT } from '../../../i18n';
import { CARD_TYPE_META, shortDay } from '../cardMeta';
import { useNow } from '../useNow';
import { useElementWidth } from '../../components/useElementWidth';
import { boardStats } from './dashboard';

const ctrl = () => useBoardController.getState();

/** A figure with its name: the dashboard's headline numbers. */
function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-line-soft bg-surface px-3 py-3 sm:px-4">
      <span className="truncate text-xs text-muted">{label}</span>
      <span className="text-2xl font-semibold sm:text-3xl">{value}</span>
      {note && <span className="text-xs text-muted">{note}</span>}
    </div>
  );
}

interface BarRow {
  key: string;
  label: ReactNode;
  value: number;
  /** The entity's own color (a label's); otherwise the accent, or danger to stand out. */
  color?: LabelColor;
  danger?: boolean;
}

/**
 * Horizontal bars as a table: the name, a thin bar from a shared baseline and
 * the number at its tip. One color for one series; labels keep their own.
 */
function BarTable({ title, rows }: { title: string; rows: BarRow[] }) {
  const t = useT();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="rounded-xl border border-line-soft bg-surface p-4">
      <table className="w-full border-separate border-spacing-y-1 text-sm">
        <caption className="mb-2 text-left font-pixel text-base">{title}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="group/bar">
              <th scope="row" className="w-2/5 max-w-0 pr-3 text-left font-normal">
                <span className="block truncate">{row.label}</span>
              </th>
              <td>
                <span className="flex items-center gap-2">
                  {row.value > 0 && (
                    <span
                      aria-hidden
                      className={cx(
                        'h-3.5 rounded-r-[4px] group-hover/bar:brightness-110',
                        row.color && 'cb-fill',
                      )}
                      data-color={row.color}
                      style={{
                        width: `${(row.value / max) * 85}%`,
                        background: row.color
                          ? `var(--label-${row.color}-ink)`
                          : row.danger
                            ? 'var(--danger)'
                            : 'var(--accent)',
                      }}
                    />
                  )}
                  <span className="text-xs text-muted tabular-nums">
                    {row.value.toLocaleString(t.locale)}
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Round steps for the points axis, at most 5, up to the first one at or over the total. */
function pointTicks(total: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => total / s <= 5) ?? 1000;
  const ticks = [0];
  while (ticks.at(-1)! < total) ticks.push(ticks.at(-1)! + step);
  return ticks;
}

const H = 220;
const PAD = { top: 12, right: 56, bottom: 26, left: 36 };

/** The burndown line chart: remaining points per day against the ideal line. */
function BurndownChart({
  days,
  total,
  sprint,
}: {
  days: { day: string; remaining: number | null }[];
  total: number;
  sprint: string;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const width = useElementWidth(box);
  const [active, setActive] = useState<number | null>(null);
  const n = days.length;
  const ideal = (i: number) => (n > 1 ? total * (1 - i / (n - 1)) : 0);
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = H - PAD.top - PAD.bottom;
  const ticks = pointTicks(total);
  const top = Math.max(1, ticks.at(-1)!);
  const x = (i: number) => PAD.left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const known = days.flatMap((d, i) => (d.remaining === null ? [] : [{ i, v: d.remaining }]));
  const last = known.at(-1);
  const path = known.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(p.v)}`).join(' ');
  // As many dates as fit (about 70px each, at most five), always the first and the last.
  const every = Math.max(1, Math.ceil(n / Math.min(5, Math.max(2, Math.floor(plotW / 70)))));
  // A step date too close to the last one is left out, so they never overlap.
  const xLabels = days.flatMap((d, i) =>
    (i % every === 0 && n - 1 - i >= every / 2) || i === n - 1 ? [{ i, day: d.day }] : [],
  );
  const pick = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || n === 0) return;
    const at = ((clientX - rect.left - PAD.left) / Math.max(1, plotW)) * (n - 1);
    setActive(Math.min(n - 1, Math.max(0, Math.round(at))));
  };
  const current = active === null ? null : days[active];
  const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString(t.locale);

  return (
    <div
      ref={box}
      role="group"
      tabIndex={0}
      aria-label={t('dashboard.chartLabel', { sprint })}
      className="relative rounded-lg outline-offset-2"
      onPointerMove={(e) => pick(e.clientX)}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const step = e.key === 'ArrowLeft' ? -1 : 1;
        setActive((a) => Math.min(n - 1, Math.max(0, (a ?? last?.i ?? 0) + step)));
      }}
    >
      {width > 0 && (
        <svg width={width} height={H} aria-hidden className="block overflow-visible">
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={PAD.left}
                x2={PAD.left + plotW}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--line-soft)"
              />
              <text
                x={PAD.left - 8}
                y={y(v)}
                dy="0.32em"
                textAnchor="end"
                fontSize={11}
                fill="var(--muted)"
                className="tabular-nums"
              >
                {v}
              </text>
            </g>
          ))}
          {xLabels.map(({ i, day }) => (
            <text
              key={day}
              x={x(i)}
              y={H - 6}
              textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
              fontSize={11}
              fill="var(--muted)"
            >
              {shortDay(day)}
            </text>
          ))}
          {/* The ideal: a reference line, named at its end. */}
          <line
            x1={x(0)}
            y1={y(total)}
            x2={x(n - 1)}
            y2={y(0)}
            stroke="var(--muted)"
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
          <text x={x(n - 1) + 6} y={y(0)} dy="0.32em" fontSize={11} fill="var(--muted)">
            {t('dashboard.ideal')}
          </text>
          {current && (
            <line
              x1={x(active!)}
              x2={x(active!)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke="var(--faint)"
            />
          )}
          <path
            d={path}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {last && (
            <>
              <circle
                cx={x(last.i)}
                cy={y(last.v)}
                r={4}
                fill="var(--accent)"
                stroke="var(--surface)"
                strokeWidth={2}
              />
              <text
                x={x(last.i) + 8}
                y={y(last.v)}
                dy="0.32em"
                fontSize={12}
                fill="var(--ink)"
                fontWeight={600}
              >
                {last.v}
              </text>
            </>
          )}
          {current && current.remaining !== null && (
            <circle
              cx={x(active!)}
              cy={y(current.remaining)}
              r={4}
              fill="var(--accent)"
              stroke="var(--surface)"
              strokeWidth={2}
            />
          )}
        </svg>
      )}
      {current && (
        <div
          role="status"
          className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-lg border border-line-soft bg-surface px-2.5 py-1.5 text-xs shadow-lift"
          style={
            x(active!) > width / 2 ? { right: width - x(active!) + 10 } : { left: x(active!) + 10 }
          }
        >
          <p className="mb-1 text-muted">{shortDay(current.day)}</p>
          <p className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-accent" />
            <strong className="tabular-nums">
              {current.remaining === null ? '—' : fmt(current.remaining)}
            </strong>
            <span className="text-muted">{t('dashboard.remaining')}</span>
          </p>
          <p className="flex items-center gap-1.5">
            <span className="w-3 border-t-[1.5px] border-dashed border-muted" />
            <strong className="tabular-nums">{fmt(ideal(active!))}</strong>
            <span className="text-muted">{t('dashboard.ideal')}</span>
          </p>
        </div>
      )}
    </div>
  );
}

/** The burndown section: sprint picker, its dates (editable when saved here) and the chart. */
function BurndownSection({
  board,
  today,
  include,
  readOnly,
}: {
  board: Board;
  today: string;
  include: (card: Card) => boolean;
  readOnly: boolean;
}) {
  const t = useT();
  const names = sprintNames(board);
  const [chosen, setChosen] = useState<string | null>(null);
  const sprint = chosen && names.includes(chosen) ? chosen : currentSprint(board, today);
  const span = useMemo(() => (sprint ? sprintWindow(board, sprint) : null), [board, sprint]);
  const [editing, setEditing] = useState(false);
  const [dates, setDates] = useState({ start: '', end: '' });
  const [bad, setBad] = useState(false);
  const data = useMemo(
    () => (sprint && span ? burndown(board, sprint, span, today, include) : null),
    [board, sprint, span, today, include],
  );
  const canEdit = !readOnly && !board.github;

  const body = (): ReactNode => {
    if (!sprint || !span || !data)
      return <p className="text-sm text-muted">{t('dashboard.noSprints')}</p>;
    if (data.total === 0) return <p className="text-sm text-muted">{t('dashboard.noPoints')}</p>;
    const known = data.days.filter((d) => d.remaining !== null);
    return (
      <>
        <BurndownChart days={data.days} total={data.total} sprint={sprint} />
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-accent" />
            {t('dashboard.remaining')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-[1.5px] border-dashed border-muted" />
            {t('dashboard.ideal')}
          </span>
          {data.unestimated > 0 && <span>{t.n('dashboard.unestimated', data.unestimated)}</span>}
        </div>
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs text-muted hover:text-ink">
            {t('dashboard.asTable')}
          </summary>
          <table className="mt-2 w-full max-w-sm text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-1 font-normal">
                  {t('dashboard.day')}
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  {t('dashboard.remaining')}
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  {t('dashboard.ideal')}
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.days.map((d, i) => (
                <tr key={d.day} className="border-t border-line-soft">
                  <td className="py-0.5">{shortDay(d.day)}</td>
                  <td className="py-0.5 text-right">{d.remaining ?? '—'}</td>
                  <td className="py-0.5 text-right">
                    {(
                      Math.round(
                        (data.days.length > 1 ? data.total * (1 - i / (data.days.length - 1)) : 0) *
                          10,
                      ) / 10
                    ).toLocaleString(t.locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <p className="sr-only">
          {t('dashboard.summary', {
            sprint,
            remaining: known.at(-1)?.remaining ?? data.total,
            total: data.total,
          })}
        </p>
      </>
    );
  };

  return (
    <section className="rounded-xl border border-line-soft bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="font-pixel text-base">{t('dashboard.burndown')}</h2>
        {names.length > 0 && sprint && (
          <select
            aria-label={t('cardDetail.sprint')}
            className="h-8 rounded-lg border border-line bg-surface px-2 text-sm"
            value={sprint}
            onChange={(e) => {
              setChosen(e.target.value);
              setEditing(false);
            }}
          >
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
        {span && (
          <span className="text-xs text-muted">
            {shortDay(span.start)} – {shortDay(span.end)} ·{' '}
            {t.n('dashboard.days', daysBetween(span.start, span.end) + 1)} ·{' '}
            {t(`dashboard.source.${span.source}`)}
          </span>
        )}
        {canEdit && sprint && span && !editing && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDates({ start: span.start, end: span.end });
              setBad(false);
              setEditing(true);
            }}
          >
            {t('dashboard.editDates')}
          </Button>
        )}
      </div>
      {editing && sprint && (
        <form
          className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-line-soft bg-surface-2 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            const { start, end } = dates;
            // The board ignores invalid dates: say so instead of closing.
            if (!start || !end || start > end || daysBetween(start, end) >= SPRINT_MAX_DAYS) {
              setBad(true);
              return;
            }
            ctrl().saveSprint(board.id, { name: sprint, start, end });
            setEditing(false);
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t('dashboard.start')}
            <Input
              type="date"
              required
              value={dates.start}
              onChange={(e) => setDates((d) => ({ ...d, start: e.target.value }))}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t('dashboard.end')}
            <Input
              type="date"
              required
              min={dates.start || undefined}
              value={dates.end}
              onChange={(e) => setDates((d) => ({ ...d, end: e.target.value }))}
            />
          </label>
          <Button type="submit" variant="primary" size="sm">
            {t('dashboard.saveDates')}
          </Button>
          {span?.source === 'saved' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                ctrl().removeSprint(board.id, sprint);
                setEditing(false);
              }}
            >
              {t('dashboard.resetDates')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            {t('common.cancel')}
          </Button>
          {bad && (
            <p role="alert" className="w-full text-xs text-danger">
              {t('dashboard.badDates')}
            </p>
          )}
        </form>
      )}
      {body()}
    </section>
  );
}

export function DashboardView({ board, readOnly = false }: { board: Board; readOnly?: boolean }) {
  const t = useT();
  const now = useNow();
  const today = localDay(new Date(now));
  const filter = useBoardFilter(board.id);
  const me = useIdentity((s) => s.id);
  const filtering = isFilterActive(filter);
  const features = PROFILE_FEATURES[board.profile];

  const include = useMemo(() => {
    const date = new Date(now);
    return (card: Card) =>
      !filtering || cardMatches(card, filter, board.labels, date, me, board.fields);
  }, [filtering, filter, board.labels, board.fields, me, now]);
  const stats = useMemo(() => boardStats(board, today, include), [board, today, include]);
  const pct = stats.total ? Math.round((stats.done / stats.total) * 100) : 0;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 pt-2 pb-8">
      {filtering && <p className="text-xs text-muted">{t('dashboard.filtered')}</p>}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatTile label={t('dashboard.cards')} value={stats.total.toLocaleString(t.locale)} />
        <StatTile
          label={t('dashboard.done')}
          value={stats.done.toLocaleString(t.locale)}
          note={t('dashboard.doneShare', { pct })}
        />
        <StatTile label={t('dashboard.overdue')} value={stats.overdue.toLocaleString(t.locale)} />
      </div>
      {features.agile && (
        <BurndownSection board={board} today={today} include={include} readOnly={readOnly} />
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <BarTable
          title={t('dashboard.byColumn')}
          rows={stats.byColumn.map(({ column, count }) => ({
            key: column.id,
            label: column.title,
            value: count,
          }))}
        />
        <BarTable
          title={t('dashboard.byDue')}
          rows={stats.byDue.map(({ bucket, count }) => ({
            key: bucket,
            label: t(`dashboard.due.${bucket}`),
            value: count,
            danger: bucket === 'overdue',
          }))}
        />
        {board.labels.length > 0 && (
          <BarTable
            title={t('dashboard.byLabel')}
            rows={stats.byLabel.map(({ label, count }) => ({
              key: label?.id ?? 'none',
              label: label?.name ?? t('dashboard.noLabel'),
              value: count,
              color: label?.color,
            }))}
          />
        )}
        {features.cardTypes && (
          <BarTable
            title={t('dashboard.byType')}
            rows={stats.byType.map(({ type, count }) => ({
              key: type,
              label: t(CARD_TYPE_META[type].label),
              value: count,
            }))}
          />
        )}
      </div>
    </div>
  );
}
