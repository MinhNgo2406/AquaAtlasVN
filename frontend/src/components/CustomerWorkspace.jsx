import { useEffect, useRef, useState } from 'react';
import WaterHistory from './WaterHistory.jsx';
import { apiRequest } from '../api.js';

const vietnamDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const today = () => vietnamDate.format(new Date());
const newTask = () => ({ title: '', dueDate: today(), cadenceDays: '' });
const waterFields = [
  ['temperature', 'Nhiệt độ (°C)', 60],
  ['ph', 'pH', 14],
  ['ammonia', 'Ammonia (mg/L)', 1000],
  ['nitrite', 'Nitrite (mg/L)', 1000],
  ['nitrate', 'Nitrate (mg/L)', 1000],
  ['waterChangePercent', 'Nước đã thay (%)', 100],
];

function groupTasks(tasks, date) {
  const groups = { 'Quá hạn': [], 'Hôm nay': [], 'Sắp tới': [] };
  for (const task of tasks) {
    if (task.completedAt) continue;
    const due = String(task.dueDate).slice(0, 10);
    const group = due < date ? 'Quá hạn' : due === date ? 'Hôm nay' : 'Sắp tới';
    groups[group].push(task);
  }
  return Object.entries(groups);
}

export default function CustomerWorkspace({ fish, user, onUseTank }) {
  return user?.role === 'customer' ? <AquariumWorkspace key={user.email} fish={fish} onUseTank={onUseTank} /> : null;
}

function AquariumWorkspace({ fish, onUseTank }) {
  const [aquariums, setAquariums] = useState([]);
  const [name, setName] = useState('');
  const [volumeLiters, setVolumeLiters] = useState('');
  const [fishIds, setFishIds] = useState([]);
  const [fishCounts, setFishCounts] = useState({});
  const [editingId, setEditingId] = useState(null);

  function loadAquarium(aquarium) {
    setEditingId(aquarium?.id ?? null);
    setName(aquarium?.name ?? '');
    setVolumeLiters(aquarium?.volumeLiters ?? '');
    setFishIds(aquarium?.fishIds ?? []);
    setFishCounts(aquarium?.fishCounts ?? {});
  }
  const [taskDrafts, setTaskDrafts] = useState({});
  const [logDrafts, setLogDrafts] = useState({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const activeSubmissions = useRef(new Set());
  const [pendingSubmissions, setPendingSubmissions] = useState([]);

  async function submitOnce(key, action) {
    if (activeSubmissions.current.has(key)) return;
    activeSubmissions.current.add(key);
    setPendingSubmissions((current) => [...current, key]);
    try {
      await action();
    } finally {
      activeSubmissions.current.delete(key);
      setPendingSubmissions((current) => current.filter((item) => item !== key));
    }
  }

  async function refresh() {
    const data = await apiRequest('/api/aquariums', {}, 'Không kết nối được máy chủ.');
    setAquariums(data.aquariums);
  }

  useEffect(() => {
    refresh().catch((error) => setNotice(error.message));
  }, []);

  function updateDraft(setDrafts, aquariumId, draft, field, value) {
    setDrafts((current) => ({
      ...current,
      [aquariumId]: { ...draft, [field]: value },
    }));
  }

  function handleTaskSubmit(event, aquariumId) {
    event.preventDefault();
    void submitOnce(`task:${aquariumId}`, () => saveTask(aquariumId));
  }

  function handleLogSubmit(event, aquariumId) {
    event.preventDefault();
    void submitOnce(`log:${aquariumId}`, () => addLog(aquariumId));
  }

  async function saveAquarium(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await apiRequest(editingId ? `/api/aquariums/${editingId}` : '/api/aquariums', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify({ name, volumeLiters: Number(volumeLiters), fishIds, fishCounts }),
      }, 'Không kết nối được máy chủ.');
      loadAquarium();
      setNotice(editingId ? 'Đã cập nhật hồ sơ bể.' : 'Đã lưu bể cá vào tài khoản của bạn.');
      await refresh();
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveTask(aquariumId) {
    const { id, ...draft } = taskDrafts[aquariumId] || newTask();
    try {
      await apiRequest(`/api/aquariums/${aquariumId}/tasks${id ? `/${id}` : ''}`, {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(draft),
      }, 'Không kết nối được máy chủ.');
      setTaskDrafts((current) => ({ ...current, [aquariumId]: newTask() }));
      setNotice(id ? 'Đã cập nhật lịch chăm sóc.' : 'Đã thêm lịch chăm sóc.');
      await refresh();
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function completeTask(aquariumId, task) {
    try {
      await apiRequest(`/api/aquariums/${aquariumId}/tasks/${task.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({ dueDate: String(task.dueDate).slice(0, 10) }),
      }, 'Không kết nối được máy chủ.');
      setNotice('Đã ghi nhận công việc hoàn thành.');
      await refresh();
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function addLog(aquariumId) {
    const draft = logDrafts[aquariumId] || {};
    try {
      await apiRequest(`/api/aquariums/${aquariumId}/logs`, {
        method: 'POST',
        body: JSON.stringify(draft),
      }, 'Không kết nối được máy chủ.');
      setLogDrafts((current) => ({ ...current, [aquariumId]: { title: '', note: '' } }));
      setNotice('Đã thêm ghi chú vào nhật ký.');
      await refresh();
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function deleteAquarium(id) {
    if (!window.confirm('Xóa bể này cùng lịch chăm sóc và nhật ký?')) return;
    try {
      await apiRequest(`/api/aquariums/${id}`, { method: 'DELETE' }, 'Không kết nối được máy chủ.');
      await refresh();
      if (editingId === id) loadAquarium();
      setNotice('Đã xóa hồ sơ bể.');
    } catch (error) {
      setNotice(error.message);
    }
  }

  return (
    <section className="section customer-workspace" id="account-tools">
      <div className="eyebrow"><span /> GÓC CỦA BẠN</div>
      <div className="section-heading compact">
        <h2>Chăm bể theo<br /><em>lịch riêng.</em></h2>
        <p>Lưu thông tin bể, tạo nhắc việc định kỳ và ghi lại những lần chăm sóc. Nội dung này chỉ thuộc tài khoản của bạn.</p>
      </div>
      {notice && <p className="workspace-notice" role="status">{notice}</p>}
      <form id="aquarium-editor" className="workspace-create" onSubmit={saveAquarium}>
        <h3>{editingId ? "Sửa hồ sơ bể" : "Thêm bể cá"}</h3>
        <div className="workspace-form-row">
          <label>
            Tên bể
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ví dụ: Bể phòng khách" maxLength="100" required />
          </label>
          <label>
            Dung tích (lít)
            <input type="number" min="1" max="1000000" value={volumeLiters} onChange={(event) => setVolumeLiters(event.target.value)} required />
          </label>
        </div>
        <fieldset className="workspace-fish-picker">
          <legend>Loài cá đang nuôi (không bắt buộc)</legend>
          {fish.map((item) => (
            <label key={item.id}>
              <input
                type="checkbox"
                checked={fishIds.includes(item.id)}
                onChange={(event) => setFishIds((current) => (
                  event.target.checked
                    ? [...current, item.id]
                    : current.filter((id) => id !== item.id)
                ))}
              />
              {item.name}
            </label>
          ))}
        </fieldset>
        {fishIds.length > 0 && <fieldset className="task-fields">
          <legend>Số lượng đang nuôi (không bắt buộc)</legend>
          {fishIds.map((id) => {
            const item = fish.find((entry) => entry.id === id);
            return item ? <label key={id}>{item.name}
              <input type="number" min="1" max="10000" value={fishCounts[id] ?? ''}
                onChange={(event) => setFishCounts({ ...fishCounts, [id]: event.target.value === '' ? '' : Number(event.target.value) })} />
            </label> : <button key={id} type="button" onClick={() => setFishIds(fishIds.filter((entry) => entry !== id))}>
              Bỏ loài đã rời danh mục ({id})
            </button>;
          })}
        </fieldset>}
        {editingId && <button type="button" className="admin-secondary" disabled={busy} onClick={() => loadAquarium()}>Hủy sửa bể</button>}
        <button className="admin-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu bể cá'}</button>
      </form>

      <div className="workspace-aquariums">
        {aquariums.length === 0 && <p className="empty-state">Bạn chưa lưu bể nào. Tạo hồ sơ để bắt đầu theo dõi lịch chăm sóc.</p>}
        {aquariums.map((aquarium) => {
          const selectedFish = fish.filter((item) => aquarium.fishIds.includes(item.id));
          const taskGroups = groupTasks(aquarium.tasks, today());
          const taskDraft = taskDrafts[aquarium.id] || newTask();
          const logDraft = logDrafts[aquarium.id] || { title: '', note: '' };
          return (
            <article className="workspace-aquarium" key={aquarium.id}>
              <header>
                <div>
                  <h3>{aquarium.name}</h3>
                  <p>
                    {aquarium.volumeLiters} L · {selectedFish.length
                      ? selectedFish.map((item) => aquarium.fishCounts?.[item.id] ? `${item.name} × ${aquarium.fishCounts[item.id]}` : item.name).join(', ')
                      : 'Chưa ghi loài cá'}
                  </p>
                </div>
                <div className="task-actions">
                  <a className="admin-secondary" href="#aquarium-editor" onClick={() => loadAquarium(aquarium)}>Sửa thông tin bể</a>
                  <a className="admin-secondary" href="#tank-finder" onClick={() => onUseTank(aquarium)}>Tìm cá cho bể này</a>
                <button type="button" className="admin-danger" onClick={() => deleteAquarium(aquarium.id)}>
                  Xóa bể
                </button>
                </div>
              </header>
              <div className="workspace-columns">
              <section>
                <h4>Lịch chăm sóc</h4>
                <form className="workspace-inline-form" onSubmit={(event) => handleTaskSubmit(event, aquarium.id)}>
                  <input
                    aria-label="Tên công việc chăm sóc"
                    placeholder="Ví dụ: Thay một phần nước"
                    value={taskDraft.title}
                    onChange={(event) => updateDraft(setTaskDrafts, aquarium.id, taskDraft, 'title', event.target.value)}
                    required
                  />
                  <input
                    type="date"
                    aria-label="Ngày đến hạn"
                    value={taskDraft.dueDate}
                    onChange={(event) => updateDraft(setTaskDrafts, aquarium.id, taskDraft, 'dueDate', event.target.value)}
                    required
                  />
                  <input
                    type="number"
                    min="1"
                    max="365"
                    aria-label="Lặp lại mỗi bao nhiêu ngày"
                    placeholder="Lặp ngày"
                    value={taskDraft.cadenceDays}
                    onChange={(event) => updateDraft(setTaskDrafts, aquarium.id, taskDraft, 'cadenceDays', event.target.value)}
                  />
                  <button className="admin-primary" disabled={pendingSubmissions.includes(`task:${aquarium.id}`)}>{taskDraft.id ? 'Lưu thay đổi' : 'Thêm'}</button>
                  {taskDraft.id && <button type="button" className="admin-secondary" onClick={() => setTaskDrafts((current) => ({ ...current, [aquarium.id]: newTask() }))}>Hủy sửa</button>}
                </form>
                {taskGroups.map(([label, tasks]) => <div className="task-group" key={label}>
                  <h5>{label} ({tasks.length})</h5>
                  {tasks.length > 0 && <ul className="workspace-list">
                    {tasks.map((task) => (
                      <li key={task.id}>
                        <span>
                          <strong>{task.title}</strong>
                          <small>Hạn {String(task.dueDate).slice(0, 10)}{task.cadenceDays ? ` · lặp ${task.cadenceDays} ngày` : ''}</small>
                        </span>
                        <div className="task-actions">
                          <button type="button" className="admin-secondary" onClick={() => setTaskDrafts((current) => ({
                            ...current,
                            [aquarium.id]: { ...task, dueDate: String(task.dueDate).slice(0, 10), cadenceDays: task.cadenceDays ?? '' },
                          }))}>Sửa</button>
                          <button type="button" className="admin-secondary" onClick={() => completeTask(aquarium.id, task)}>Hoàn thành</button>
                        </div>
                      </li>
                    ))}
                  </ul>}
                </div>)}
              </section>
              <section>
                <h4>Nhật ký chăm sóc</h4>
                <form className="workspace-log-form" onSubmit={(event) => handleLogSubmit(event, aquarium.id)}>
                  <input
                    aria-label="Tiêu đề ghi chú"
                    placeholder="Ví dụ: Kiểm tra pH"
                    value={logDraft.title}
                    onChange={(event) => updateDraft(setLogDrafts, aquarium.id, logDraft, 'title', event.target.value)}
                    required
                  />
                  <textarea
                    aria-label="Nội dung ghi chú"
                    placeholder="Kết quả đo nước, lượng thức ăn, dấu hiệu quan sát…"
                    value={logDraft.note}
                    onChange={(event) => updateDraft(setLogDrafts, aquarium.id, logDraft, 'note', event.target.value)}
                  />
                  <fieldset className="task-fields">
                    <legend>Kết quả đo nước (không bắt buộc)</legend>
                    {waterFields.map(([id, label, max]) => <label key={id}>
                      {label}
                      <input type="number" step="any" min="0" max={max} value={logDraft.measurements?.[id] ?? ''}
                        onChange={(event) => updateDraft(setLogDrafts, aquarium.id, logDraft, 'measurements', {
                          ...logDraft.measurements, [id]: event.target.value,
                        })} />
                    </label>)}
                  </fieldset>
                  <button className="admin-primary" disabled={pendingSubmissions.includes(`log:${aquarium.id}`)}>Ghi nhật ký</button>
                </form>
                <WaterHistory logs={aquarium.logs} fields={waterFields} />
              </section>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
