import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const origin = process.env.BASE_URL || 'http://localhost:8080';

async function request(path, status, { method = 'GET', body, cookie } = {}) {
  const response = await fetch(new URL(path, origin), {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(response.status, status, `${method} ${path}`);
  return response;
}

async function register() {
  const response = await request('/api/auth/register', 201, {
    method: 'POST',
    body: { name: 'AquaAtlas CI', email: `${randomUUID()}@example.test`, password: randomUUID() },
  });
  return response.headers.get('set-cookie').split(';')[0];
}

const cookie = await register();
const otherCookie = await register();
await Promise.all(['neon', 'guppy'].map((id) => request(`/api/favorites/${id}`, 200, {
  method: 'PUT', cookie,
})));
const saved = await (await request('/api/favorites', 200, { cookie })).json();
assert.deepEqual(saved.fishIds.sort(), ['guppy', 'neon']);
await request('/api/favorites/neon', 200, { method: 'DELETE', cookie: otherCookie });
const unchanged = await (await request('/api/favorites', 200, { cookie })).json();
assert.deepEqual(unchanged.fishIds.sort(), ['guppy', 'neon']);
await request('/api/favorites/neon', 200, { method: 'DELETE', cookie });
const remaining = await (await request('/api/favorites', 200, { cookie })).json();
assert.deepEqual(remaining.fishIds, ['guppy']);
console.log('Đạt kiểm tra lưu đồng thời, bỏ lưu và phân quyền cá yêu thích.');

let path;
try {
  const created = await request('/api/aquariums', 201, {
    method: 'POST', cookie, body: { name: 'Bể thử', volumeLiters: 60, fishIds: ['neon'] },
  });
  path = `/api/aquariums/${(await created.json()).aquarium.id}`;
  const task = await request(`${path}/tasks`, 201, {
    method: 'POST', cookie, body: { title: 'Đo pH', dueDate: '2027-01-01' },
  });
  const taskId = (await task.json()).task.id;
  await request(`${path}/tasks/${taskId}`, 200, {
    method: 'PATCH', cookie, body: { title: 'Đo lại pH', dueDate: '2027-01-02' },
  });
  await request(`${path}/logs`, 201, {
    method: 'POST', cookie, body: { title: 'Thay nước', measurements: { ph: 7.2, waterChangePercent: 20 } },
  });

  const update = { name: 'Bể đã chỉnh', volumeLiters: 80, fishIds: ['neon', 'guppy'], fishCounts: { neon: 6, guppy: 3 } };
  await request(path, 404, { method: 'PATCH', cookie: otherCookie, body: update });
  await request(path, 400, { method: 'PATCH', cookie, body: { ...update, fishCounts: { neon: -1 } } });
  await request(path, 200, { method: 'PATCH', cookie, body: update });
  const { aquariums } = await (await request('/api/aquariums', 200, { cookie })).json();
  const [tank] = aquariums;
  assert.equal(tank.volumeLiters, 80);
  assert.deepEqual(tank.fishCounts, update.fishCounts);
  assert.equal(tank.tasks[0].title, 'Đo lại pH');
  assert.deepEqual(tank.logs[0].measurements, { ph: 7.2, waterChangePercent: 20 });
  console.log('Đạt kiểm tra tạo và sửa bể, phân quyền, sửa lịch và lưu chỉ số nước.');
} finally {
  if (path) await request(path, 200, { method: 'DELETE', cookie });
}
