import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { CalendarDayCell } from '../../components/calendar';
import { useI18n } from '../../i18n';
import { useTaskStore } from '../../stores/taskStore';
import { addDays, todayStr } from '../../services/dateUtil';

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const LEGEND: { status: string; glyph: string; color: string }[] = [
  { status: 'full', glyph: '●', color: 'var(--color-primary)' },
  { status: 'basic', glyph: '◐', color: 'var(--color-accent)' },
  { status: 'participated', glyph: '·', color: 'var(--color-warning)' },
  { status: 'rest', glyph: '—', color: 'var(--color-accent)' },
  { status: 'recovery', glyph: '♡', color: 'var(--color-warning)' },
  { status: 'paused', glyph: '‖', color: 'var(--color-text-muted)' },
  { status: 'unrecorded', glyph: '', color: 'var(--color-text-muted)' },
];

export default function CalendarPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const today = todayStr();
  const dayStatus = useTaskStore((s) => s.dayStatus);
  const [monthOffset, setMonthOffset] = useState(0);

  const base = new Date(today + 'T00:00:00');
  const viewDate = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leading = (viewDate.getDay() + 6) % 7; // Monday-first grid
  const totalCells = Math.ceil((leading + daysInMonth) / 7) * 7;
  const firstOfMonthStr = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const gridStart = addDays(firstOfMonthStr, -leading);

  const cells = Array.from({ length: totalCells }, (_, i) => {
    const dateStr = addDays(gridStart, i);
    const d = new Date(dateStr + 'T00:00:00');
    return {
      dateStr,
      day: d.getDate(),
      otherMonth: d.getMonth() !== month,
      isToday: dateStr === today,
      status: dayStatus[dateStr],
    };
  });

  return (
    <AppScaffold>
      <TopAppBar title={t('nav.calendar')} />
      <div className="stack">
        <div className="row-between">
          <button type="button" className="icon-btn" aria-label={t('calendar.prevMonth')} onClick={() => setMonthOffset((o) => o - 1)}>‹</button>
          <div className="font-bold text-lg">{year}-{String(month + 1).padStart(2, '0')}</div>
          <button type="button" className="icon-btn" aria-label={t('calendar.nextMonth')} onClick={() => setMonthOffset((o) => o + 1)}>›</button>
        </div>
        <div className="row" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
          {WEEKDAY_KEYS.map((key) => (
            <div key={key} className="text-xs text-muted" style={{ textAlign: 'center' }}>{t(`calendar.weekday.${key}`)}</div>
          ))}
          {cells.map((c) => (
            <CalendarDayCell
              key={c.dateStr}
              day={c.day}
              status={c.status}
              isToday={c.isToday}
              otherMonth={c.otherMonth}
              ariaLabel={c.dateStr}
              onClick={() => navigate(`/calendar/${c.dateStr}`)}
            />
          ))}
        </div>

        <div className="section-title">{t('calendar.legend.title')}</div>
        <div className="row wrap" style={{ gap: 10 }}>
          {LEGEND.map((l) => (
            <span key={l.status} className="row text-xs text-muted" style={{ gap: 4 }}>
              <span style={{ color: l.color }} aria-hidden="true">{l.glyph || '○'}</span>
              {t(`status.${l.status}`)}
            </span>
          ))}
        </div>
      </div>
    </AppScaffold>
  );
}
