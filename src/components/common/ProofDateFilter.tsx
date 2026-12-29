import { useEffect, useState } from 'react';

export interface ProofDateRange {
  period: 'all' | '1' | '7' | '30' | 'custom';
  from: string;
  to: string;
}

function localDay(date: Date) {
  return [String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function useProofDateFilter(open: boolean) {
  const [range, setRange] = useState<ProofDateRange>({ period: 'all', from: '', to: '' });
  const [today, setToday] = useState(() => new Date());
  const relative = range.period !== 'all' && range.period !== 'custom';

  useEffect(() => {
    if (!open || !relative) return;
    let timer: number;
    const refresh = () => {
      const now = new Date();
      setToday(now);
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime());
    };
    refresh();
    return () => window.clearTimeout(timer);
  }, [open, relative]);

  let from = '';
  let to = '';
  if (relative) {
    // Calendar days can span 23 or 25 hours across daylight saving changes.
    const first = new Date(today);
    first.setDate(first.getDate() - Number(range.period) + 1);
    from = localDay(first);
    to = localDay(today);
  } else if (range.period === 'custom') {
    ({ from, to } = range);
  }
  const invalid = Boolean(from && to && from > to);
  const active = Boolean(from || to);
  const matches = (timestamp: string) => {
    if (!active) return true;
    const day = localDay(new Date(timestamp));
    return (!from || day >= from) && (!to || day <= to);
  };
  return { range, setRange, active, invalid, matches };
}

export function ProofDateFilter({ range, setRange, invalid }: ReturnType<typeof useProofDateFilter>) {
  return (
    <div className="proof-date-filter">
      <label>
        Date
        <select value={range.period} onChange={event =>
          setRange({ ...range, period: event.target.value as ProofDateRange['period'] })}>
          <option value="all">All dates</option>
          <option value="1">Today</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="custom">Custom range</option>
        </select>
      </label>
      {range.period === 'custom' && <>
        <label>From
          <input type="date" value={range.from} aria-invalid={invalid}
            onChange={event => setRange({ ...range, from: event.target.value })} />
        </label>
        <label>To
          <input type="date" value={range.to} aria-invalid={invalid}
            onChange={event => setRange({ ...range, to: event.target.value })} />
        </label>
        {invalid && <span role="alert">Start date must be on or before the end date.</span>}
      </>}
    </div>
  );
}
