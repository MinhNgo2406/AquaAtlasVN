import { useState } from 'react';
import { assessStock } from '../utils/catalog.js';

export default function TankFinder({ fish, onSelectFish, savedTank }) {
  const [liters, setLiters] = useState(savedTank?.volumeLiters ?? '');
  const [fishIds, setFishIds] = useState(savedTank?.fishIds ?? []);
  const [candidateId, setCandidateId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [criteria, setCriteria] = useState(null);
  const candidate = fish.find((item) => item.id === criteria?.candidateId);
  const assessment = candidate && assessStock(fish, candidate, criteria);
  const shortlist = criteria && !criteria.candidateId ? fish.filter((item) => (
    item.dataStatus === 'reviewed' && !criteria.fishIds.includes(item.id)
      && assessStock(fish, item, criteria).conflicts.length === 0
  )) : [];

  return (
    <section className="section task-panel" id="tank-finder">
      <h2>Tìm cá hợp bể của tôi</h2>
      {savedTank && <p>Đang dùng hồ sơ <strong>{savedTank.name}</strong>.</p>}
      <form className="task-fields" onSubmit={(event) => {
        event.preventDefault();
        setCriteria({ liters: Number(liters), fishIds, fishCounts: savedTank?.fishCounts || {}, candidateId, quantity: Number(quantity) || null });
      }}>
        <label>Dung tích bể (lít)
          <input type="number" min="1" max="1000000" value={liters} onChange={(event) => setLiters(event.target.value)} required />
        </label>
        <label>Cá muốn thêm
          <select value={candidateId} onChange={(event) => setCandidateId(event.target.value)}>
            <option value="">Xem danh sách gợi ý</option>
            {fish.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {candidateId && <label>Số cá muốn thêm
          <input type="number" min="1" max="10000" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </label>}
        <button className="admin-primary">Đối chiếu</button>
      </form>
      <details>
        <summary>Loài đang nuôi ({fishIds.length})</summary>
        <fieldset className="workspace-fish-picker">
          <legend>Chọn tất cả loài trong bể</legend>
          {fish.map((item) => <label key={item.id}>
            <input type="checkbox" checked={fishIds.includes(item.id)} onChange={(event) => {
              setFishIds(event.target.checked ? [...fishIds, item.id] : fishIds.filter((id) => id !== item.id));
            }} />
            {item.name}
          </label>)}
          {fishIds.filter((id) => !fish.some((item) => item.id === id)).map((id) => (
            <button key={id} type="button" onClick={() => setFishIds(fishIds.filter((item) => item !== id))}>Bỏ loài đã rời danh mục ({id})</button>
          ))}
        </fieldset>
      </details>
      {criteria && <div aria-live="polite">
        <p>Dung tích được đối chiếu theo từng loài. Hãy kiểm tra tổng số cá, kích thước bể, bộ lọc và nước đo thực tế trước khi thả thêm.</p>
        {assessment ? <>
          <h3>{candidate.name}</h3>
          {candidate.groupSize && <p>{candidate.groupSize}</p>}
          <AssessmentList label="Điều kiện khớp" items={assessment.checks} />
          <AssessmentList label="Xung đột" items={assessment.conflicts} />
          <AssessmentList label="Cần kiểm tra thêm" items={assessment.missing} />
          <button id="tank-finder-profile" className="admin-secondary" onClick={() => onSelectFish(candidate, "tank-finder-profile")}>Mở hồ sơ cá</button>
        </> : <>
          <h3>{shortlist.length} hồ sơ để xem xét</h3>
          <ul className="task-results">
            {shortlist.map((item) => <li key={item.id}>
              <button className="admin-secondary" onClick={() => {
                setCandidateId(item.id);
                setCriteria({ ...criteria, candidateId: item.id });
              }}>{item.name} · Xem đối chiếu</button>
            </li>)}
          </ul>
        </>}
      </div>}
    </section>
  );
}

function AssessmentList({ label, items }) {
  return items.length > 0 && <>
    <h4>{label}</h4>
    <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
  </>;
}
