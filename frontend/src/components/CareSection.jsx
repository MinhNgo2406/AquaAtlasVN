import { useState } from 'react';
import Button from '@mui/material/Button';
import OptionalVideo from './OptionalVideo.jsx';

const steps = [
  ['equipment', 'Chọn bể và thiết bị', 'Chọn bể theo kích thước trưởng thành và số lượng cá dự định nuôi. Chuẩn bị bộ lọc, nhiệt kế, dụng cụ kiểm tra nước và sưởi nếu loài cần.', 'Bể đặt vững, thiết bị chạy thử ổn định.'],
  ['water', 'Chuẩn bị nước', 'Xử lý clo và chloramine trong nước máy bằng sản phẩm phù hợp. Chạy bộ lọc và kiểm tra nhiệt độ, pH theo loài dự định nuôi.', 'Nước đã được xử lý và thông số phù hợp với hồ sơ loài.'],
  ['cycle', 'Chạy chu trình vi sinh khi bể chưa có cá', 'Giữ lọc hoạt động và theo dõi tiến trình bằng bộ thử ammonia, nitrite và nitrate. Xem hướng dẫn chạy chu trình ở nguồn bên dưới.', 'Đã theo dõi chu trình qua các lần đo và bộ lọc xử lý được ammonia, nitrite về 0.'],
  ['test', 'Kiểm tra nước trước ngày đón cá', 'Đo lại ammonia, nitrite, nitrate, nhiệt độ và pH. Kiểm tra giới hạn phù hợp với loài bạn chọn.', 'Ammonia và nitrite bằng 0, các thông số còn lại ổn định trong khoảng phù hợp.'],
  ['introduce', 'Thả cá theo từng đợt', 'Kiểm tra kỹ cách nuôi theo đàn, khả năng sống chung và cách cho cá làm quen với nước bể. Theo dõi hành vi cá và đo nước thường xuyên sau khi thả.', 'Cá ăn, bơi bình thường và chất lượng nước ổn định trước khi cân nhắc thêm cá.'],
];

const storageKey = 'aqua-atlas-starter-checklist';

function readChecklist() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(saved) ? steps.map(([id]) => id).filter((id) => saved.includes(id)) : [];
  } catch {
    return [];
  }
}

export default function CareSection() {
  const [completed, setCompleted] = useState(readChecklist);

  function toggleStep(id) {
    const next = completed.includes(id) ? completed.filter((step) => step !== id) : [...completed, id];
    setCompleted(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Progress remains visible for this visit. */ }
  }

  return <>
    <section className="care-band" id="care">
      <div className="care-photo">
        <OptionalVideo className="care-video" label="Cá cảnh bơi trong bể"
          source="https://videos.pexels.com/video-files/4068576/4068576-hd_1920_1080_30fps.mp4" />
      </div>
      <div className="care-copy">
        <h2>Chuẩn bị bể <em>đầu tiên.</em></h2>
        <p>Chọn thiết bị, kiểm tra nước và chuẩn bị trước khi đón cá về nhà.</p>
        <Button className="button button-lime" href="#starter">Xem checklist dựng bể</Button>
      </div>
    </section>

    <section className="section task-panel" id="starter">
      <h2>Checklist dựng bể nước ngọt</h2>
      <p role="status">Đã hoàn thành {completed.length}/{steps.length} bước trên thiết bị này.</p>
      <ol className="starter-steps">
        {steps.map(([id, title, instructions, ready]) => <li key={id}>
          <h3>{title}</h3>
          <p>{instructions}</p>
          <p><strong>Có thể chuyển bước khi</strong> {ready.charAt(0).toLocaleLowerCase('vi') + ready.slice(1)}</p>
          <label><input type="checkbox" checked={completed.includes(id)} onChange={() => toggleStep(id)} /> Đã hoàn thành<span className="visually-hidden"> bước {title}</span></label>
        </li>)}
      </ol>
      <a href="https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-fish/how-to-set-up-and-look-after-a-freshwater-tank-aquarium/" target="_blank" rel="noreferrer">
        OATA · Hướng dẫn dựng và chăm sóc bể nước ngọt ↗
      </a>
    </section>
  </>;
}
