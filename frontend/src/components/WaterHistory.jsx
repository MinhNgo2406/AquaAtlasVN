import { useState } from 'react';

const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const displayDate = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short',
});

export default function WaterHistory({ logs, fields }) {
  const [field, setField] = useState('ph');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filtered = logs.filter((log) => {
    const day = dateFormat.format(new Date(log.completedAt));
    return (!from || day >= from) && (!to || day <= to);
  });
  const label = fields.find(([id]) => id === field)?.[1];
  const readings = filtered.filter((log) => log.measurements?.[field] != null);
  const max = Math.max(1, ...readings.map((log) => log.measurements[field]));

  return <section>
    <h5>Lịch sử chỉ số và thay nước</h5>
    <div className="task-fields">
      <label>Từ ngày<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>Đến ngày<input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
      <label>Chỉ số<select value={field} onChange={(event) => setField(event.target.value)}>
        {fields.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select></label>
    </div>
    {readings.length === 0 && <p>Chưa có giá trị {label} trong khoảng ngày này.</p>}
    <ul className="workspace-list workspace-log-list" aria-label={`Lịch sử ${label} và các lần thay nước`}>
      {filtered.map((log) => {
        const value = log.measurements?.[field];
        const changed = log.measurements?.waterChangePercent;
        return <li key={log.id}>
          <div className="water-history-entry">
            <strong>{log.title}</strong>
            <small>{displayDate.format(new Date(log.completedAt))}{log.note && ` · ${log.note}`}</small>
            {changed != null && <small>Thay nước · {changed}%</small>}
            {value != null && <>
              <small>{label} · {value}</small>
              <meter aria-label={label} min={0} max={max} value={value}>{value}</meter>
            </>}
          </div>
        </li>;
      })}
    </ul>
  </section>;
}
