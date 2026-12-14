import { useState } from 'react';
import { fitsTank, hasConflictingWater } from '../utils/catalog.js';

export default function TankFinder({ fish, onSelectFish }) {
  const [liters, setLiters] = useState('');
  const [residentId, setResidentId] = useState('');
  const [criteria, setCriteria] = useState(null);
  const resident = fish.find((item) => item.id === criteria?.residentId);
  const candidates = criteria ? fish.filter((item) => {
    if (item.dataStatus !== 'reviewed' || !fitsTank(item, criteria.liters)) return false;
    if (!resident) return true;
    return item.id !== resident.id && item.group === resident.group
      && Boolean(item.compatibilityGroup) && item.compatibilityGroup === resident.compatibilityGroup
      && item.compatibilityGroup !== 'separate' && !hasConflictingWater(item, resident);
  }).sort((first, second) => first.minTankLiters - second.minTankLiters) : [];

  return (
    <section className="section task-panel" id="tank-finder">
      <h2>Tìm cá hợp bể của tôi</h2>
      <p>Xem các hồ sơ đã rà soát theo dung tích bể. Nếu đã có cá, chọn một loài để lọc sơ bộ theo nhóm nước và kiểu nuôi chung.</p>
      <form className="task-fields" onSubmit={(event) => {
        event.preventDefault();
        setCriteria({ liters: Number(liters), residentId });
      }}>
        <label>Dung tích bể (lít)
          <input type="number" min="1" max="1000000" value={liters} onChange={(event) => setLiters(event.target.value)} required />
        </label>
        <label>Một loài đang nuôi
          <select value={residentId} onChange={(event) => setResidentId(event.target.value)}>
            <option value="">Chưa chọn loài</option>
            {fish.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <button className="admin-primary">Xem gợi ý</button>
      </form>
      {criteria && <div aria-live="polite">
        <p><strong>{candidates.length} gợi ý cho bể {criteria.liters} L{resident && ` có ${resident.name}`}.</strong></p>
        {resident && !fitsTank(resident, criteria.liters) && <p>Hãy đối chiếu lại dung tích bể với hồ sơ loài đang nuôi.</p>}
        <p>Dung tích trong hồ sơ là mốc tham khảo cho từng loài. Khi ghép cá, hãy kiểm tra số lượng cả đàn, kích thước trưởng thành và tính cách trước khi mua.</p>
        {candidates.length === 0 && <p>Chưa có hồ sơ đã rà soát khớp các điều kiện này.</p>}
        <ul className="task-results">
          {candidates.map((item) => <li key={item.id}>
            <button className="admin-secondary" onClick={() => onSelectFish(item)}>{item.name}</button>
            <span>Mốc bể {item.minTankLiters} L · {item.groupSize || 'Xem hồ sơ để kiểm tra nhu cầu nuôi theo nhóm.'}</span>
          </li>)}
        </ul>
      </div>}
    </section>
  );
}
