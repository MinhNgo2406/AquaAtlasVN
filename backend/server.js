import { createServer } from 'node:http';
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import pg from 'pg';
import { emailResetSettings, sendResetEmail } from './password-reset.js';

const { Pool } = pg;
const scrypt = promisify(scryptCallback);
const port = Number(process.env.PORT || 3000);
const sessionDays = 7;
const sessionCookie = 'aqua_session';
const adminUsername = (process.env.ADMIN_USERNAME || 'admin').trim().toLocaleLowerCase('vi');
const adminEmail = `${adminUsername}@aquaatlas.local`;
const publicDeployment = process.env.PUBLIC_DEPLOYMENT === 'true';
const mediaDirectory = new URL('./uploads/', import.meta.url);
const uploadLimitBytes = 50 * 1024 * 1024;
const mediaTypes = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['image/gif', 'gif'],
  ['image/apng', 'png'],
  ['video/mp4', 'mp4'], ['video/webm', 'webm'],
]);
const rateLimits = new Map();
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'aqua_atlas',
  user: process.env.DB_USER || 'aqua_atlas',
  password: process.env.DB_PASSWORD || 'aqua-atlas-local-dev',
  connectionTimeoutMillis: 5000,
});

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, data, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(JSON.stringify(data));
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

function fishMetadata(fish) {
  const title = escapeHtml(`${fish.name} — AquaAtlas Vietnam`);
  const description = escapeHtml([fish.scientificName, fish.description, fish.tank].filter(Boolean).join(' · '));
  let image;
  try {
    const url = new URL(fish.image, process.env.APP_ORIGIN || 'http://localhost:8080');
    if (['https:', 'http:'].includes(url.protocol)) image = escapeHtml(url.href);
  } catch { /* The remaining metadata is still useful. */ }
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    image && `<meta property="og:image" content="${image}">`,
  ].filter(Boolean).join('\n');
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn.');
  }
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw new HttpError(400, 'Dữ liệu JSON không hợp lệ.');
  }
}

function parseAquarium(body) {
  const name = String(body.name || '').trim();
  const volumeLiters = Number(body.volumeLiters);
  const fishIds = Array.isArray(body.fishIds) ? [...new Set(body.fishIds)] : [];
  if (!name || name.length > 100 || !Number.isInteger(volumeLiters) || volumeLiters < 1 || volumeLiters > 1000000) {
    throw new HttpError(400, 'Nhập tên bể và dung tích nguyên từ 1 đến 1.000.000 lít.');
  }
  if (fishIds.length > 50 || fishIds.some((id) => typeof id !== 'string' || !/^[a-z0-9-]{1,100}$/.test(id))) {
    throw new HttpError(400, 'Danh sách cá trong bể không hợp lệ.');
  }
  const fishCounts = {};
  for (const id of fishIds) {
    const count = body.fishCounts?.[id];
    if (count == null || count === '') continue;
    if (!Number.isInteger(count) || count < 1 || count > 10000) {
      throw new HttpError(400, 'Số lượng mỗi loài phải là số nguyên từ 1 đến 10.000.');
    }
    fishCounts[id] = count;
  }
  return { name, volumeLiters, fishIds, fishCounts };
}

function parseTask(body) {
  const title = String(body.title || '').trim();
  const dueDate = String(body.dueDate || '');
  const cadenceDays = body.cadenceDays === '' || body.cadenceDays == null ? null : Number(body.cadenceDays);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? new Date(dueDate) : null;
  if (!title || title.length > 160 || !date || !Number.isFinite(date.getTime())
    || date.toISOString().slice(0, 10) !== dueDate || dueDate.startsWith('0000')
    || (cadenceDays !== null && (!Number.isInteger(cadenceDays) || cadenceDays < 1 || cadenceDays > 365))) {
    throw new HttpError(400, 'Nhập tên công việc, ngày hợp lệ và chu kỳ lặp từ 1 đến 365 ngày nếu có.');
  }
  return { title, dueDate, cadenceDays };
}

function parseMeasurements(input) {
  const ranges = { temperature: [0, 60], ph: [0, 14], ammonia: [0, 1000], nitrite: [0, 1000], nitrate: [0, 1000], waterChangePercent: [0, 100] };
  const measurements = {};
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const value = input?.[key];
    if (value === '' || value == null) continue;
    const number = Number(value);
    if (!['number', 'string'].includes(typeof value) || !String(value).trim()
      || !Number.isFinite(number) || number < min || number > max) {
      throw new HttpError(400, 'Chỉ số đo nước nằm ngoài khoảng cho phép.');
    }
    measurements[key] = number;
  }
  return measurements;
}

async function readUpload(request) {
  const contentType = request.headers['content-type'] || '';
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.slice(1).find(Boolean);
  if (!contentType.toLowerCase().startsWith('multipart/form-data') || !boundary) {
    throw new HttpError(400, 'Chọn một file ảnh hoặc video hợp lệ.');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > uploadLimitBytes + 64 * 1024) throw new HttpError(413, 'File tải lên tối đa 50 MB.');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const marker = Buffer.from(`--${boundary}`);
  let position = body.indexOf(marker) + marker.length;

  while (position >= marker.length) {
    if (body.subarray(position, position + 2).equals(Buffer.from('--'))) break;
    if (body.subarray(position, position + 2).equals(Buffer.from('\r\n'))) position += 2;
    const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), position);
    if (headerEnd < 0) break;
    const headers = body.subarray(position, headerEnd).toString('utf8');
    const nextBoundary = body.indexOf(Buffer.from(`\r\n--${boundary}`), headerEnd + 4);
    if (nextBoundary < 0) break;
    const file = body.subarray(headerEnd + 4, nextBoundary);
    const filename = headers.match(/filename="([^"]*)"/i)?.[1];
    const fieldName = headers.match(/name="([^"]+)"/i)?.[1];
    if (!filename && fieldName === 'kind') request.uploadKind = body.subarray(headerEnd + 4, nextBoundary).toString('utf8');
    if (filename) {
      const mimeType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim().toLowerCase();
      const extension = mediaTypes.get(mimeType);
      if (!extension) throw new HttpError(415, 'Định dạng hỗ trợ: JPG, PNG, WebP, GIF, MP4 hoặc WebM.');
      if (!file.length) throw new HttpError(400, 'File đang trống.');
      if (file.length > uploadLimitBytes) throw new HttpError(413, 'File tải lên tối đa 50 MB.');
      return { file, mimeType, extension, kind: request.uploadKind };
    }
    position = nextBoundary + 2 + marker.length;
  }
  throw new HttpError(400, 'Không tìm thấy file cần tải lên.');
}

function isUploadedMedia(value, extensions = ['jpg', 'png', 'webp', 'gif', 'mp4', 'webm']) {
  return typeof value === 'string' && new RegExp(`^/media/[a-f0-9]{24}\\.(${extensions.join('|')})$`).test(value);
}

async function sendMedia(request, response, pathname) {
  const filename = pathname.slice('/media/'.length);
  if (!/^[a-f0-9]{24}\.(jpg|png|webp|gif|mp4|webm)$/.test(filename)) throw new HttpError(404, 'Không tìm thấy file.');
  let fileStat;
  try { fileStat = await stat(new URL(filename, mediaDirectory)); } catch { throw new HttpError(404, 'Không tìm thấy file.'); }
  if (!fileStat.isFile()) throw new HttpError(404, 'Không tìm thấy file.');
  const mediaUrl = new URL(filename, mediaDirectory);
  const extension = filename.split('.').pop();
  const mimeType = [...mediaTypes].find(([, ext]) => ext === extension)?.[0] || 'application/octet-stream';
  let start = 0;
  let end = fileStat.size - 1;
  let status = 200;
  const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if (request.headers.range && !range) {
    response.writeHead(416, { 'Content-Range': `bytes */${fileStat.size}` });
    response.end();
    return;
  }
  if (range) {
    start = range[1] ? Number(range[1]) : Math.max(0, fileStat.size - Number(range[2]));
    end = range[2] && range[1] ? Math.min(Number(range[2]), fileStat.size - 1) : fileStat.size - 1;
    if (start > end || start >= fileStat.size) {
      response.writeHead(416, { 'Content-Range': `bytes */${fileStat.size}` });
      response.end();
      return;
    }
    status = 206;
  }
  response.writeHead(status, {
    'Content-Type': mimeType,
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${fileStat.size}` } : {}),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
  });
  createReadStream(mediaUrl, { start, end }).pipe(response);
}

function getCookie(request, name) {
  const cookies = request.headers.cookie?.split(';') || [];
  const cookie = cookies.map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  return cookie?.slice(name.length + 1);
}

function sessionCookieHeader(token, maxAge) {
  const secure = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  return `${sessionCookie}=${token}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

async function derivePasswordKey(password, salt) {
  return scrypt(password, salt, 64);
}

async function hashPassword(password, salt = randomBytes(16)) {
  const key = await derivePasswordKey(password, salt);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const [saltText, keyText] = storedHash.split(':');
  if (!saltText || !keyText) return false;
  const expected = Buffer.from(keyText, 'hex');
  const actual = await derivePasswordKey(password, Buffer.from(saltText, 'hex'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function publicUser(row) {
  return { name: row.display_name, email: row.email, role: row.role };
}

async function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + sessionDays * 24 * 60 * 60 * 1000);
  await pool.query(
    'INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
    [hashToken(token), userId, expiresAt],
  );
  return token;
}

async function getUser(request) {
  const token = getCookie(request, sessionCookie);
  if (!token) return null;
  const result = await pool.query(
    `SELECT users.id, users.email, users.display_name, users.role
       FROM auth_sessions
       JOIN users ON users.id = auth_sessions.user_id
      WHERE auth_sessions.token_hash = $1 AND auth_sessions.expires_at > NOW()`,
    [hashToken(token)],
  );
  return result.rows[0] || null;
}

async function requireUser(request, role) {
  const user = await getUser(request);
  if (!user) throw new HttpError(401, 'Vui lòng đăng nhập để tiếp tục.');
  if (role && user.role !== role) throw new HttpError(403, 'Tài khoản này không có quyền thực hiện thao tác.');
  return user;
}

function getClientAddress(request) {
  if (process.env.TRUST_PROXY === 'true') {
    const forwardedAddress = request.headers['x-real-ip'];
    if (typeof forwardedAddress === 'string' && forwardedAddress.trim()) {
      return forwardedAddress.split(',')[0].trim();
    }
  }
  return request.socket.remoteAddress || 'unknown';
}

function enforceRateLimit(request, action, maxRequests, windowMs) {
  const now = Date.now();
  const key = `${getClientAddress(request)}:${action}`;
  let limit = rateLimits.get(key);

  if (!limit || limit.expiresAt <= now) {
    limit = { count: 0, expiresAt: now + windowMs };
    rateLimits.set(key, limit);
  }

  limit.count += 1;
  if (limit.count > maxRequests) {
    throw new HttpError(429, 'Bạn thao tác hơi nhanh. Vui lòng đợi một lúc rồi thử lại.');
  }
}

function validateDeploymentConfig() {
  if (!publicDeployment) return;

  if (!process.env.DB_PASSWORD || process.env.DB_PASSWORD.length < 24) {
    throw new Error('PUBLIC_DEPLOYMENT yêu cầu DB_PASSWORD có ít nhất 24 ký tự.');
  }
  if (!process.env.ADMIN_USERNAME || adminUsername === 'admin') {
    throw new Error('PUBLIC_DEPLOYMENT yêu cầu ADMIN_USERNAME riêng, không dùng tên mặc định.');
  }
  if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 16) {
    throw new Error('PUBLIC_DEPLOYMENT yêu cầu ADMIN_PASSWORD có ít nhất 16 ký tự.');
  }
  if (process.env.COOKIE_SECURE !== 'true' || process.env.TRUST_PROXY !== 'true') {
    throw new Error('PUBLIC_DEPLOYMENT yêu cầu COOKIE_SECURE=true và TRUST_PROXY=true.');
  }
}

async function saveFish(inputFish, { allowIncomplete = false } = {}) {
  const fish = inputFish && typeof inputFish === 'object' ? { ...inputFish } : inputFish;
  if (!fish || typeof fish !== 'object' || !/^[a-z0-9-]{1,80}$/.test(fish.id || '')) {
    throw new HttpError(400, 'Mã loài cá không hợp lệ.');
  }
  if (!fish.name?.trim() || !fish.scientificName?.trim()) {
    throw new HttpError(400, 'Vui lòng nhập tên thường gọi và tên khoa học.');
  }
  if (!allowIncomplete) {
    const isWebUrl = (value) => {
      try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
    };
    const requiredText = ['description', 'summary', 'tank', 'temperature', 'ph', 'groupSize', 'food', 'compatibility', 'imageCredit'];
    if (requiredText.some((key) => typeof fish[key] !== 'string' || !fish[key].trim())) {
      throw new HttpError(400, 'Hãy điền đủ mô tả, thông số, chăm sóc và ghi công ảnh trước khi lưu.');
    }
    if (!(isWebUrl(fish.image) || isUploadedMedia(fish.image, ['jpg', 'png', 'webp'])) || (fish.imageSource && !isWebUrl(fish.imageSource))) {
      throw new HttpError(400, 'Ảnh cần là URL HTTP/HTTPS hoặc file đã tải lên; nếu nhập trang nguồn ảnh, URL phải hợp lệ.');
    }
    if (fish.animatedImage && (!(isWebUrl(fish.animatedImage) || isUploadedMedia(fish.animatedImage, ['png', 'webp', 'gif']))
      || (fish.animatedImageSource && !isWebUrl(fish.animatedImageSource)) || !fish.animatedImageCredit?.trim())) {
      throw new HttpError(400, 'Ảnh động cần là GIF/WebP/PNG hợp lệ và có ghi công ảnh.');
    }
    if (fish.video && (!(isWebUrl(fish.video) || isUploadedMedia(fish.video, ['mp4', 'webm'])) || (fish.videoSource && !isWebUrl(fish.videoSource)) || !fish.videoCredit?.trim())) {
      throw new HttpError(400, 'Nếu thêm video, hãy chọn file hoặc nhập URL video, ghi công và trang nguồn hợp lệ nếu có.');
    }
    if (!Array.isArray(fish.sources) || !fish.sources.length || fish.sources.some((source) => !source.label?.trim() || !isWebUrl(source.url))) {
      throw new HttpError(400, 'Thêm ít nhất một nguồn tham khảo có tên và URL HTTP/HTTPS hợp lệ.');
    }
    if (!Number.isInteger(Number(fish.minTankLiters)) || Number(fish.minTankLiters) < 1) {
      throw new HttpError(400, 'Dung tích bể dùng để lọc cần là số lít nguyên lớn hơn 0.');
    }
    if (!['peaceful', 'active', 'independent', 'semi-aggressive'].includes(fish.temperament)) {
      throw new HttpError(400, 'Chọn một giá trị tính cách trong danh sách.');
    }
    if (!['community', 'separate', 'coldwater-community', 'large-community'].includes(fish.compatibilityGroup)) {
      throw new HttpError(400, 'Chọn một nhóm tương thích trong danh sách.');
    }
    if (!['livebearer', 'tetra', 'rainbowfish', 'danio', 'rasbora', 'barb', 'gourami', 'cichlid', 'catfish', 'loach', 'shark', 'coldwater', 'tankbuster', 'betta', 'other'].includes(fish.family)) {
      throw new HttpError(400, 'Chọn một nhóm loài trong danh sách.');
    }
    fish.dataStatus = 'reviewed';
    fish.reviewedAt = new Date().toISOString().slice(0, 10);
  } else if (!fish.imageSource || !fish.imageCredit || !Array.isArray(fish.sources) || !fish.sources.length
    || !Number.isInteger(Number(fish.minTankLiters)) || !fish.temperament || !fish.compatibilityGroup || !fish.family) {
    fish.dataStatus = 'needs-review';
  }
  const result = await pool.query(
    `INSERT INTO fish (id, data, sort_order)
     VALUES ($1, $2::jsonb, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM fish))
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
     RETURNING data`,
    [fish.id, JSON.stringify(fish)],
  );
  return result.rows[0].data;
}

async function saveShop(inputShop) {
  const shop = inputShop && typeof inputShop === 'object' ? { ...inputShop } : {};
  const required = ['name', 'address', 'hours', 'verification', 'note', 'sourceLabel'];
  if (!/^[a-z0-9-]{1,100}$/.test(shop.id || '') || required.some((key) => typeof shop[key] !== 'string' || !shop[key].trim())) {
    throw new HttpError(400, 'Mã, tên, địa chỉ, giờ, nguồn xác minh và ghi chú cửa hàng là bắt buộc.');
  }
  if (!['hcm', 'hanoi', 'haiphong', 'cantho', 'nhatrang'].includes(shop.city)) {
    throw new HttpError(400, 'Chọn một tỉnh/thành phố trong danh sách.');
  }
  for (const key of ['source']) {
    try {
      if (!['http:', 'https:'].includes(new URL(shop[key]).protocol)) throw new Error();
    } catch {
      throw new HttpError(400, 'Trang nguồn cần là liên kết HTTP hoặc HTTPS hợp lệ.');
    }
  }
  if (shop.categories !== undefined && (!Array.isArray(shop.categories)
    || shop.categories.some((category) => !['freshwater', 'koi', 'equipment'].includes(category)))) {
    throw new HttpError(400, 'Chọn nhóm cá hoặc vật tư hợp lệ.');
  }
  shop.phone = String(shop.phone || '').trim();
  shop.verifiedAt = String(shop.verifiedAt || new Date().toISOString().slice(0, 10));
  shop.isActive = shop.isActive !== false;
  const result = await pool.query(
    `INSERT INTO shops (id, data, is_active, sort_order)
     VALUES ($1, $2::jsonb, $3, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM shops))
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, is_active = EXCLUDED.is_active, updated_at = NOW()
     RETURNING data, is_active AS "isActive"`,
    [shop.id, JSON.stringify(shop), shop.isActive],
  );
  return { ...result.rows[0].data, isActive: result.rows[0].isActive };
}

async function route(request, response) {
  const url = new URL(request.url, 'http://localhost');
  const { pathname } = url;

  if (request.method === 'GET' && pathname.startsWith('/media/')) {
    await sendMedia(request, response, pathname);
    return;
  }

  if (request.method === 'POST' && pathname === '/api/admin/media') {
    await requireUser(request, 'admin');
    const { file, mimeType, extension, kind } = await readUpload(request);
    const acceptedTypes = {
      image: ['image/jpeg', 'image/png', 'image/webp'],
      animatedImage: ['image/gif', 'image/webp', 'image/apng', 'image/png'],
      video: ['video/mp4', 'video/webm'],
    };
    if (!acceptedTypes[kind]?.includes(mimeType)) {
      throw new HttpError(415, 'Chọn đúng loại file cho ảnh tĩnh, ảnh động hoặc video.');
    }
    await mkdir(mediaDirectory, { recursive: true });
    const filename = `${randomBytes(12).toString('hex')}.${extension}`;
    await writeFile(new URL(filename, mediaDirectory), file, { flag: 'wx' });
    send(response, 201, {
      url: `/media/${filename}`,
      mimeType: mimeType === 'image/apng' ? 'image/png' : mimeType,
      size: file.length,
    });
    return;
  }

  if (request.method === 'GET' && pathname === '/api/health') {
    await pool.query('SELECT 1');
    send(response, 200, { status: 'ok', service: 'aqua-atlas-backend', database: 'connected' });
    return;
  }

  const fishMetaMatch = pathname.match(/^\/api\/fish-meta\/([a-z0-9-]{1,100})$/);
  if (request.method === 'GET' && fishMetaMatch) {
    const result = await pool.query('SELECT data FROM fish WHERE id = $1', [fishMetaMatch[1]]);
    const fish = result.rows[0]?.data;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    response.end(fish ? fishMetadata(fish) : '<title>Không tìm thấy hồ sơ cá — AquaAtlas Vietnam</title><meta name="robots" content="noindex">');
    return;
  }

  if (request.method === 'GET' && pathname === '/api/fish') {
    const result = await pool.query('SELECT data FROM fish ORDER BY sort_order, id');
    send(response, 200, result.rows.map((row) => row.data));
    return;
  }

  if (request.method === 'GET' && pathname === '/api/shops') {
    const result = await pool.query('SELECT data FROM shops WHERE is_active ORDER BY sort_order, id');
    send(response, 200, result.rows.map((row) => row.data));
    return;
  }

  if (request.method === 'GET' && pathname === '/api/admin/shops') {
    await requireUser(request, 'admin');
    const result = await pool.query('SELECT data, is_active AS "isActive" FROM shops ORDER BY sort_order, id');
    send(response, 200, { shops: result.rows.map((row) => ({ ...row.data, isActive: row.isActive })) });
    return;
  }

  if (request.method === 'PUT' && pathname === '/api/admin/shops') {
    await requireUser(request, 'admin');
    const body = await readBody(request);
    send(response, 200, { shop: await saveShop(body) });
    return;
  }

  const shopStatusMatch = pathname.match(/^\/api\/admin\/shops\/([a-z0-9-]{1,100})\/status$/);
  if (request.method === 'PATCH' && shopStatusMatch) {
    await requireUser(request, 'admin');
    const body = await readBody(request);
    if (typeof body.isActive !== 'boolean') throw new HttpError(400, 'Trạng thái cửa hàng không hợp lệ.');
    const result = await pool.query(
      'UPDATE shops SET is_active = $1, data = jsonb_set(data, \'{isActive}\', to_jsonb($1::boolean), true), updated_at = NOW() WHERE id = $2 RETURNING data, is_active AS "isActive"',
      [body.isActive, shopStatusMatch[1]],
    );
    if (!result.rowCount) throw new HttpError(404, 'Không tìm thấy cửa hàng.');
    send(response, 200, { shop: { ...result.rows[0].data, isActive: result.rows[0].isActive } });
    return;
  }

  if (request.method === 'POST' && pathname === '/api/auth/forgot-password') {
    enforceRateLimit(request, 'forgot-password', 5, 60 * 60 * 1000);
    const settings = emailResetSettings();
    if (!settings) throw new HttpError(503, 'Website hiện chưa bật dịch vụ gửi email đặt lại mật khẩu.');
    const body = await readBody(request);
    const email = String(body.email || '').trim().toLocaleLowerCase('vi');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, 'Vui lòng nhập email hợp lệ.');
    }
    const token = randomBytes(32).toString('hex');
    // Keep the same public response for all valid email addresses.
    const reset = await pool.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       SELECT id, $2, NOW() + INTERVAL '30 minutes' FROM users WHERE email = $1 AND role = 'customer'
       ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at
       WHERE password_resets.expires_at <= NOW() + INTERVAL '28 minutes'
       RETURNING user_id`,
      [email, hashToken(token)],
    );
    if (reset.rowCount) {
      sendResetEmail(settings, email, token).catch(async () => {
        console.error('Không gửi được email đặt lại mật khẩu.');
        await pool.query('DELETE FROM password_resets WHERE token_hash = $1', [hashToken(token)])
          .catch(() => console.error('Không xóa được yêu cầu đặt lại mật khẩu lỗi.'));
      });
    }
    send(response, 202, { message: 'Nếu email thuộc một tài khoản khách, bạn sẽ nhận được liên kết đặt lại mật khẩu. Hãy kiểm tra cả thư rác.' });
    return;
  }

  if (request.method === 'POST' && pathname === '/api/auth/reset-password') {
    enforceRateLimit(request, 'reset-password', 12, 15 * 60 * 1000);
    const body = await readBody(request);
    const token = String(body.token || '');
    const password = String(body.password || '');
    if (!/^[a-f0-9]{64}$/.test(token)) throw new HttpError(400, 'Liên kết đặt lại mật khẩu không hợp lệ.');
    if (password.length < 8 || password.length > 128) {
      throw new HttpError(400, 'Mật khẩu cần có từ 8 đến 128 ký tự.');
    }
    const result = await pool.query(
      `WITH consumed AS (
         DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > NOW() RETURNING user_id
       ), updated AS (
         UPDATE users SET password_hash = $2 FROM consumed
          WHERE users.id = consumed.user_id AND users.role = 'customer' RETURNING users.id
       ), revoked AS (
         DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM updated)
       )
       SELECT id FROM updated`,
      [hashToken(token), await hashPassword(password)],
    );
    if (!result.rowCount) throw new HttpError(400, 'Liên kết đã được dùng hoặc đã hết hạn. Hãy yêu cầu liên kết mới.');
    send(response, 200, { message: 'Đã đổi mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới.' }, { 'Set-Cookie': sessionCookieHeader('', 0) });
    return;
  }

  if (request.method === 'POST' && pathname === '/api/auth/register') {
    enforceRateLimit(request, 'register', 5, 60 * 60 * 1000);
    const body = await readBody(request);
    const email = String(body.email || '').trim().toLocaleLowerCase('vi');
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Vui lòng nhập email hợp lệ.');
    if (email === adminEmail) throw new HttpError(409, 'Email này không thể dùng để đăng ký khách.');
    if (!name || name.length > 100) throw new HttpError(400, 'Tên cần có từ 1 đến 100 ký tự.');
    if (password.length < 8 || password.length > 128) throw new HttpError(400, 'Mật khẩu cần có từ 8 đến 128 ký tự.');

    try {
      const result = await pool.query(
        `INSERT INTO users (email, display_name, password_hash, role)
         VALUES ($1, $2, $3, 'customer')
         RETURNING id, email, display_name, role`,
        [email, name, await hashPassword(password)],
      );
      const token = await createSession(result.rows[0].id);
      send(response, 201, { user: publicUser(result.rows[0]) }, { 'Set-Cookie': sessionCookieHeader(token, sessionDays * 24 * 60 * 60) });
    } catch (error) {
      if (error.code === '23505') throw new HttpError(409, 'Email này đã được dùng để tạo tài khoản.');
      throw error;
    }
    return;
  }

  if (request.method === 'POST' && pathname === '/api/auth/login') {
    enforceRateLimit(request, 'login', 12, 15 * 60 * 1000);
    const body = await readBody(request);
    const login = String(body.email || '').trim().toLocaleLowerCase('vi');
    const password = String(body.password || '');
    if (login.length > 254 || password.length > 128) {
      throw new HttpError(401, 'Email hoặc mật khẩu chưa đúng.');
    }
    const email = login === adminUsername ? adminEmail : login;
    const result = await pool.query(
      'SELECT id, email, display_name, role, password_hash FROM users WHERE email = $1',
      [email],
    );
    const account = result.rows[0];
    if (!account || !await verifyPassword(password, account.password_hash)) {
      throw new HttpError(401, 'Email hoặc mật khẩu chưa đúng.');
    }
    const token = await createSession(account.id);
    send(response, 200, { user: publicUser(account) }, { 'Set-Cookie': sessionCookieHeader(token, sessionDays * 24 * 60 * 60) });
    return;
  }

  if (request.method === 'GET' && pathname === '/api/auth/me') {
    const user = await getUser(request);
    if (!user) throw new HttpError(401, 'Chưa đăng nhập.');
    send(response, 200, { user: publicUser(user) });
    return;
  }

  if (request.method === 'POST' && pathname === '/api/auth/logout') {
    const token = getCookie(request, sessionCookie);
    if (token) await pool.query('DELETE FROM auth_sessions WHERE token_hash = $1', [hashToken(token)]);
    send(response, 200, { status: 'ok' }, { 'Set-Cookie': sessionCookieHeader('', 0) });
    return;
  }

  if (request.method === 'GET' && pathname === '/api/favorites') {
    const user = await requireUser(request, 'customer');
    const result = await pool.query('SELECT fish_id FROM favorites WHERE user_id = $1 ORDER BY created_at', [user.id]);
    send(response, 200, { fishIds: result.rows.map((row) => row.fish_id) });
    return;
  }

  const favoriteMatch = pathname.match(/^\/api\/favorites\/([a-z0-9-]{1,80})$/);
  if (favoriteMatch && ['PUT', 'DELETE'].includes(request.method)) {
    const user = await requireUser(request, 'customer');
    const [, fishId] = favoriteMatch;
    if (request.method === 'PUT') {
      try {
        await pool.query(
          'INSERT INTO favorites (user_id, fish_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [user.id, fishId],
        );
      } catch (error) {
        if (error.code === '23503') throw new HttpError(404, 'Không tìm thấy hồ sơ cá.');
        throw error;
      }
    } else {
      await pool.query('DELETE FROM favorites WHERE user_id = $1 AND fish_id = $2', [user.id, fishId]);
    }
    send(response, 200, { saved: request.method === 'PUT' });
    return;
  }

  if (request.method === 'PUT' && pathname === '/api/favorites') {
    const user = await requireUser(request, 'customer');
    const body = await readBody(request);
    if (!Array.isArray(body.fishIds) || body.fishIds.length > 200 || body.fishIds.some((id) => typeof id !== 'string')) {
      throw new HttpError(400, 'Danh sách cá yêu thích không hợp lệ.');
    }
    const fishIds = [...new Set(body.fishIds)];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (fishIds.length) {
        const found = await client.query('SELECT id FROM fish WHERE id = ANY($1::varchar[])', [fishIds]);
        if (found.rowCount !== fishIds.length) throw new HttpError(400, 'Danh sách có loài cá không tồn tại.');
      }
      await client.query('DELETE FROM favorites WHERE user_id = $1', [user.id]);
      if (fishIds.length) {
        await client.query(
          'INSERT INTO favorites (user_id, fish_id) SELECT $1, unnest($2::varchar[])',
          [user.id, fishIds],
        );
      }
      await client.query('COMMIT');
      send(response, 200, { fishIds });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return;
  }

  if (request.method === 'GET' && pathname === '/api/aquariums') {
    const user = await requireUser(request, 'customer');
    const result = await pool.query(
      `SELECT a.id, a.name, a.volume_liters AS "volumeLiters", a.fish_ids AS "fishIds", a.fish_counts AS "fishCounts",
              a.created_at AS "createdAt",
              COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'id', t.id, 'title', t.title, 'dueDate', t.due_date,
                'cadenceDays', t.cadence_days, 'completedAt', t.completed_at
              ) ORDER BY t.completed_at NULLS FIRST, t.due_date) FROM care_tasks t WHERE t.aquarium_id = a.id), '[]'::jsonb) AS tasks,
              COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'id', l.id, 'title', l.title, 'note', l.note, 'measurements', l.measurements, 'completedAt', l.completed_at
              ) ORDER BY l.completed_at DESC) FROM care_logs l WHERE l.aquarium_id = a.id), '[]'::jsonb) AS logs
         FROM aquariums a WHERE a.user_id = $1 ORDER BY a.created_at DESC`,
      [user.id],
    );
    send(response, 200, { aquariums: result.rows });
    return;
  }

  const aquariumMatch = pathname.match(/^\/api\/aquariums\/(\d+)$/);
  const createAquarium = request.method === 'POST' && pathname === '/api/aquariums';
  const editAquarium = request.method === 'PATCH' && aquariumMatch;
  if (createAquarium || editAquarium) {
    const user = await requireUser(request, 'customer');
    const body = await readBody(request);
    const { name, volumeLiters, fishIds, fishCounts } = parseAquarium(body);
    if (fishIds.length) {
      const known = await pool.query(
        `SELECT id FROM fish WHERE id = ANY($1::varchar[])
         UNION
         SELECT jsonb_array_elements_text(fish_ids) AS id FROM aquariums
          WHERE user_id = $2 AND id = $3`,
        [fishIds, user.id, editAquarium ? aquariumMatch[1] : null],
      );
      const knownIds = new Set(known.rows.map((row) => row.id));
      if (fishIds.some((id) => !knownIds.has(id))) {
        throw new HttpError(400, 'Danh sách có loài cá không tồn tại.');
      }
    }
    const stock = [name, volumeLiters, JSON.stringify(fishIds), JSON.stringify(fishCounts), user.id];
    const fields = 'id, name, volume_liters AS "volumeLiters", fish_ids AS "fishIds", fish_counts AS "fishCounts", created_at AS "createdAt"';
    if (editAquarium) {
      const result = await pool.query(
        `UPDATE aquariums SET name = $1, volume_liters = $2, fish_ids = $3, fish_counts = $4, updated_at = NOW()
         WHERE user_id = $5 AND id = $6 RETURNING ${fields}`,
        [...stock, aquariumMatch[1]],
      );
      if (!result.rowCount) throw new HttpError(404, 'Không tìm thấy bể cá của bạn.');
      send(response, 200, { aquarium: result.rows[0] });
    } else {
      const result = await pool.query(
        `INSERT INTO aquariums (name, volume_liters, fish_ids, fish_counts, user_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING ${fields}`, stock,
      );
      send(response, 201, { aquarium: { ...result.rows[0], tasks: [], logs: [] } });
    }
    return;
  }

  if (request.method === 'DELETE' && aquariumMatch) {
    const user = await requireUser(request, 'customer');
    const result = await pool.query('DELETE FROM aquariums WHERE id = $1 AND user_id = $2 RETURNING id', [aquariumMatch[1], user.id]);
    if (!result.rowCount) throw new HttpError(404, 'Không tìm thấy bể cá của bạn.');
    send(response, 200, { id: result.rows[0].id });
    return;
  }

  const editTaskMatch = pathname.match(/^\/api\/aquariums\/(\d+)\/tasks\/(\d+)$/);
  if (request.method === 'PATCH' && editTaskMatch) {
    const user = await requireUser(request, 'customer');
    const [, aquariumId, taskId] = editTaskMatch;
    const { title, dueDate, cadenceDays } = parseTask(await readBody(request));
    const result = await pool.query(
      `UPDATE care_tasks AS task
          SET title = $1, due_date = $2, cadence_days = $3
         FROM aquariums AS aquarium
        WHERE aquarium.id = task.aquarium_id AND aquarium.user_id = $4
          AND aquarium.id = $5 AND task.id = $6 AND task.completed_at IS NULL
        RETURNING task.id, task.title, task.due_date AS "dueDate", task.cadence_days AS "cadenceDays"`,
      [title, dueDate, cadenceDays, user.id, aquariumId, taskId],
    );
    if (!result.rowCount) throw new HttpError(404, 'Không tìm thấy công việc đang chờ của bể này.');
    send(response, 200, { task: result.rows[0] });
    return;
  }

  const aquariumTasksMatch = pathname.match(/^\/api\/aquariums\/(\d+)\/(tasks|logs)$/);
  if (request.method === 'POST' && aquariumTasksMatch) {
    const user = await requireUser(request, 'customer');
    const aquariumId = aquariumTasksMatch[1];
    const body = await readBody(request);
    const owner = await pool.query('SELECT id FROM aquariums WHERE id = $1 AND user_id = $2', [aquariumId, user.id]);
    if (!owner.rowCount) throw new HttpError(404, 'Không tìm thấy bể cá của bạn.');
    const title = String(body.title || '').trim();
    if (!title || title.length > 160) throw new HttpError(400, 'Tên công việc cần từ 1 đến 160 ký tự.');
    if (aquariumTasksMatch[2] === 'tasks') {
      const { title, dueDate, cadenceDays } = parseTask(body);
      const result = await pool.query(
        'INSERT INTO care_tasks (aquarium_id, title, due_date, cadence_days) VALUES ($1, $2, $3, $4) RETURNING id, title, due_date AS "dueDate", cadence_days AS "cadenceDays", completed_at AS "completedAt"',
        [aquariumId, title, dueDate, cadenceDays],
      );
      send(response, 201, { task: result.rows[0] });
    } else {
      const note = String(body.note || '').trim().slice(0, 2000);
      const measurements = parseMeasurements(body.measurements);
      const result = await pool.query(
        'INSERT INTO care_logs (aquarium_id, user_id, title, note, measurements) VALUES ($1, $2, $3, $4, $5) RETURNING id, title, note, measurements, completed_at AS "completedAt"',
        [aquariumId, user.id, title, note, JSON.stringify(measurements)],
      );
      send(response, 201, { log: result.rows[0] });
    }
    return;
  }

  const completeTaskMatch = pathname.match(/^\/api\/aquariums\/(\d+)\/tasks\/(\d+)\/complete$/);
  if (request.method === 'POST' && completeTaskMatch) {
    const user = await requireUser(request, 'customer');
    const aquariumId = completeTaskMatch[1];
    const taskId = completeTaskMatch[2];
    const { dueDate } = await readBody(request);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const taskResult = await client.query(
        `SELECT t.id, t.title, t.cadence_days AS "cadenceDays", t.due_date::text AS "dueDate" FROM care_tasks t
          JOIN aquariums a ON a.id = t.aquarium_id
         WHERE t.id = $1 AND t.aquarium_id = $2 AND a.user_id = $3 AND t.completed_at IS NULL FOR UPDATE`,
        [taskId, aquariumId, user.id],
      );
      if (!taskResult.rowCount) throw new HttpError(404, 'Không tìm thấy công việc chưa hoàn tất.');
      const task = taskResult.rows[0];
      if (dueDate != null && dueDate !== task.dueDate) {
        throw new HttpError(409, 'Công việc đã thay đổi. Hãy kiểm tra ngày đến hạn mới.');
      }
      const log = await client.query(
        'INSERT INTO care_logs (aquarium_id, user_id, task_id, title) VALUES ($1, $2, $3, $4) RETURNING id, title, note, completed_at AS "completedAt"',
        [aquariumId, user.id, taskId, task.title],
      );
      const updated = task.cadenceDays
        ? await client.query('UPDATE care_tasks SET due_date = GREATEST(due_date, (NOW() AT TIME ZONE \'Asia/Ho_Chi_Minh\')::date) + cadence_days WHERE id = $1 RETURNING id, title, due_date AS "dueDate", cadence_days AS "cadenceDays", completed_at AS "completedAt"', [taskId])
        : await client.query('UPDATE care_tasks SET completed_at = NOW() WHERE id = $1 RETURNING id, title, due_date AS "dueDate", cadence_days AS "cadenceDays", completed_at AS "completedAt"', [taskId]);
      await client.query('COMMIT');
      send(response, 200, { task: updated.rows[0], log: log.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
    return;
  }

  if (request.method === 'POST' && pathname === '/api/reports') {
    const user = await requireUser(request, 'customer');
    enforceRateLimit(request, 'report', 20, 60 * 60 * 1000);
    const body = await readBody(request);
    const targetType = String(body.targetType || '');
    const targetId = String(body.targetId || '').trim();
    const targetLabel = String(body.targetLabel || '').trim();
    const message = String(body.message || '').trim();
    if (!['fish', 'shop'].includes(targetType) || !targetId || targetId.length > 100 || !targetLabel || targetLabel.length > 200 || message.length < 10 || message.length > 2000) {
      throw new HttpError(400, 'Chọn nội dung cần góp ý và nhập mô tả từ 10 đến 2.000 ký tự.');
    }
    if (targetType === 'fish') {
      const exists = await pool.query('SELECT 1 FROM fish WHERE id = $1', [targetId]);
      if (!exists.rowCount) throw new HttpError(404, 'Không tìm thấy hồ sơ cá này.');
    }
    const result = await pool.query(
      'INSERT INTO content_reports (user_id, target_type, target_id, target_label, message) VALUES ($1, $2, $3, $4, $5) RETURNING id, status, created_at AS "createdAt"',
      [user.id, targetType, targetId, targetLabel, message],
    );
    send(response, 201, { report: result.rows[0] });
    return;
  }

  if (request.method === 'GET' && pathname === '/api/admin/reports') {
    await requireUser(request, 'admin');
    const result = await pool.query(
      `SELECT r.id, r.target_type AS "targetType", r.target_id AS "targetId", r.target_label AS "targetLabel",
              r.message, r.status, r.admin_note AS "adminNote", r.created_at AS "createdAt",
              u.display_name AS "userName", u.email AS "userEmail"
         FROM content_reports r JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 500`,
    );
    send(response, 200, { reports: result.rows });
    return;
  }

  const reportMatch = pathname.match(/^\/api\/admin\/reports\/(\d+)$/);
  if (request.method === 'PATCH' && reportMatch) {
    await requireUser(request, 'admin');
    const body = await readBody(request);
    const status = String(body.status || '');
    const adminNote = String(body.adminNote || '').trim().slice(0, 2000);
    if (!['open', 'reviewing', 'resolved', 'dismissed'].includes(status)) throw new HttpError(400, 'Trạng thái báo cáo không hợp lệ.');
    const result = await pool.query(
      'UPDATE content_reports SET status = $1, admin_note = $2, updated_at = NOW() WHERE id = $3 RETURNING id, status, admin_note AS "adminNote"',
      [status, adminNote, reportMatch[1]],
    );
    if (!result.rowCount) throw new HttpError(404, 'Không tìm thấy báo cáo.');
    send(response, 200, { report: result.rows[0] });
    return;
  }

  if (request.method === 'PUT' && pathname === '/api/admin/fish') {
    await requireUser(request, 'admin');
    const body = await readBody(request);
    send(response, 200, { fish: await saveFish(body) });
    return;
  }

  if (request.method === 'PUT' && pathname === '/api/admin/fish/import') {
    await requireUser(request, 'admin');
    const body = await readBody(request);
    if (!Array.isArray(body.fish) || body.fish.length > 500) throw new HttpError(400, 'Danh sách hồ sơ cần nhập không hợp lệ.');
    const imported = [];
    for (const item of body.fish) imported.push(await saveFish(item, { allowIncomplete: true }));
    send(response, 200, { imported: imported.length });
    return;
  }

  const deleteMatch = pathname.match(/^\/api\/admin\/fish\/([a-z0-9-]{1,80})$/);
  if (request.method === 'DELETE' && deleteMatch) {
    await requireUser(request, 'admin');
    const result = await pool.query('DELETE FROM fish WHERE id = $1 RETURNING id', [deleteMatch[1]]);
    if (!result.rowCount) throw new HttpError(404, 'Không tìm thấy loài cá.');
    send(response, 200, { id: result.rows[0].id });
    return;
  }

  throw new HttpError(404, 'Không tìm thấy API này.');
}

const server = createServer(async (request, response) => {
  try {
    await route(request, response);
  } catch (error) {
    if (error instanceof HttpError) {
      send(response, error.status, { error: error.message });
      return;
    }
    console.error('Lỗi API:', error);
    send(response, 500, { error: 'Máy chủ gặp lỗi. Vui lòng thử lại sau.' });
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;

async function start() {
  validateDeploymentConfig();
  await pool.query('SELECT 1');
  const migration = await readFile(new URL('./db/migrations/002_create_app_data.sql', import.meta.url), 'utf8');
  await pool.query(migration);
  const fishMigration = await readFile(new URL('./db/migrations/003_add_freshwater_species.sql', import.meta.url), 'utf8');
  await pool.query(fishMigration);
  const attributionMigration = await readFile(new URL('./db/migrations/004_correct_image_attributions.sql', import.meta.url), 'utf8');
  await pool.query(attributionMigration);
  const qualityMigration = await readFile(new URL('./db/migrations/005_add_fish_quality_fields.sql', import.meta.url), 'utf8');
  await pool.query(qualityMigration);
  const catalogMigration = await readFile(new URL('./db/migrations/006_complete_initial_fish_catalog.sql', import.meta.url), 'utf8');
  await pool.query(catalogMigration);
  const workspaceMigration = await readFile(new URL('./db/migrations/007_customer_workspace.sql', import.meta.url), 'utf8');
  await pool.query(workspaceMigration);
  const workspaceUpgrade = await readFile(new URL('./db/migrations/013_workspace_and_password_reset.sql', import.meta.url), 'utf8');
  await pool.query(workspaceUpgrade);
  const stockMigration = await readFile(new URL('./db/migrations/015_aquarium_stock.sql', import.meta.url), 'utf8');
  await pool.query(stockMigration);
  const familyMigration = await readFile(new URL('./db/migrations/008_catalog_family_groups.sql', import.meta.url), 'utf8');
  await pool.query(familyMigration);
  const shopsMigration = await readFile(new URL('./db/migrations/010_shop_directory.sql', import.meta.url), 'utf8');
  await pool.query(shopsMigration);
  const legacySpeciesFamilies = {
    'molly': 'livebearer', 'swordtail': 'livebearer', 'zebra-danio': 'danio', 'white-cloud-minnow': 'danio',
    'harlequin-rasbora': 'rasbora', 'cherry-barb': 'barb', 'tiger-barb': 'barb', 'pearl-gourami': 'gourami',
    'dwarf-gourami': 'gourami', 'discus': 'cichlid', 'oscar': 'cichlid', 'koi': 'coldwater', 'corydoras': 'catfish',
    'bristlenose-pleco': 'catfish', 'common-pleco': 'catfish', 'kuhli-loach': 'loach', 'siamese-algae-eater': 'other',
    'rainbow-shark': 'shark', 'flowerhorn': 'cichlid', 'silver-arowana': 'tankbuster', 'glowlight-tetra': 'tetra',
    'black-skirt-tetra': 'tetra', 'electric-blue-ram': 'cichlid', 'redtail-shark': 'shark', 'common-carp-koi': 'coldwater',
  };
  for (const [id, family] of Object.entries(legacySpeciesFamilies)) {
    await pool.query(
      `UPDATE fish SET data = jsonb_set(data, '{family}', to_jsonb($2::text), true)
        WHERE id = $1 AND NOT (data ? 'family')`,
      [id, family],
    );
  }

  const catalogSchemaMigration = await readFile(new URL('./db/migrations/009_expand_freshwater_catalog.sql', import.meta.url), 'utf8');
  await pool.query(catalogSchemaMigration);
  const seedFish = JSON.parse(await readFile(new URL('./db/seeds/fish.json', import.meta.url), 'utf8'));
  const catalogUpdate = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', ['009_expand_freshwater_catalog']);
  if (!catalogUpdate.rowCount) {
    // This is a one-time catalog upgrade, not a recurring seed. It never overwrites
    // an existing admin profile and won't re-add fish an admin removes later.
    const newProfiles = seedFish.filter((item) => item.dataStatus === 'needs-review');
    for (const [index, item] of newProfiles.entries()) {
      await pool.query(
        'INSERT INTO fish (id, data, sort_order) VALUES ($1, $2::jsonb, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM fish)) ON CONFLICT (id) DO NOTHING',
        [item.id, JSON.stringify(item)],
      );
    }
    await pool.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', ['009_expand_freshwater_catalog']);
  }

  const shopSeedUpdate = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', ['010_shop_directory']);
  if (!shopSeedUpdate.rowCount) {
    const seedShops = JSON.parse(await readFile(new URL('./db/seeds/shops.json', import.meta.url), 'utf8'));
    for (const shop of seedShops) {
      await pool.query(
        'INSERT INTO shops (id, data, is_active, sort_order) VALUES ($1, $2::jsonb, $3, $4) ON CONFLICT (id) DO NOTHING',
        [shop.id, JSON.stringify(shop), shop.isActive !== false, seedShops.indexOf(shop)],
      );
    }
    await pool.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', ['010_shop_directory']);
  }

  const fishRepairMigration = await readFile(new URL('./db/migrations/011_freshwater_fish_and_images.sql', import.meta.url), 'utf8');
  await pool.query(fishRepairMigration);
  const fishRepairUpdate = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', ['011_freshwater_fish_and_images']);
  if (!fishRepairUpdate.rowCount) {
    // Add new profiles once; existing/admin-edited fish are kept. Image repairs
    // below intentionally replace only the two image fields and their credits.
    const expandedSeed = JSON.parse(await readFile(new URL('./db/seeds/fish.json', import.meta.url), 'utf8'));
    for (const item of expandedSeed.filter((profile) => profile.dataStatus === 'needs-review')) {
      await pool.query(
        'INSERT INTO fish (id, data, sort_order) VALUES ($1, $2::jsonb, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM fish)) ON CONFLICT (id) DO NOTHING',
        [item.id, JSON.stringify(item)],
      );
    }
    const imageFixes = JSON.parse(await readFile(new URL('./db/seeds/fish-image-fixes.json', import.meta.url), 'utf8'));
    for (const fix of imageFixes) {
      await pool.query(
        `UPDATE fish
            SET data = jsonb_set(jsonb_set(jsonb_set(data, '{image}', to_jsonb($2::text), true),
                '{imageSource}', to_jsonb($3::text), true), '{imageCredit}', to_jsonb($4::text), true),
                updated_at = NOW()
          WHERE id = $1`,
        [fix.id, fix.image, fix.imageSource, fix.imageCredit],
      );
    }
    await pool.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', ['011_freshwater_fish_and_images']);
  }

  const moreImageRepairMigration = await readFile(new URL('./db/migrations/012_repair_more_fish_images.sql', import.meta.url), 'utf8');
  await pool.query(moreImageRepairMigration);
  const moreImageRepairUpdate = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', ['012_repair_more_fish_images']);
  if (!moreImageRepairUpdate.rowCount) {
    const imageFixes = JSON.parse(await readFile(new URL('./db/seeds/fish-image-fixes.json', import.meta.url), 'utf8'));
    for (const fix of imageFixes) {
      await pool.query(
        `UPDATE fish
            SET data = jsonb_set(jsonb_set(jsonb_set(data, '{image}', to_jsonb($2::text), true),
                '{imageSource}', to_jsonb($3::text), true), '{imageCredit}', to_jsonb($4::text), true),
                updated_at = NOW()
          WHERE id = $1`,
        [fix.id, fix.image, fix.imageSource, fix.imageCredit],
      );
    }
    await pool.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', ['012_repair_more_fish_images']);
  }

  const commonFishReview = await readFile(new URL('./db/migrations/014_review_common_fish.sql', import.meta.url), 'utf8');
  await pool.query(commonFishReview);
  const stockReview = await readFile(new URL('./db/migrations/016_review_stock_guidance.sql', import.meta.url), 'utf8');
  await pool.query(stockReview);

  const adminPassword = process.env.ADMIN_PASSWORD || 'aqua-demo';
  const adminHash = await hashPassword(adminPassword);
  await pool.query(
    `INSERT INTO users (email, display_name, password_hash, role)
     VALUES ($1, 'Quản trị viên', $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name, password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [adminEmail, adminHash],
  );

  setInterval(() => {
    pool.query('DELETE FROM auth_sessions WHERE expires_at <= NOW()').catch(console.error);
    const now = Date.now();
    for (const [key, limit] of rateLimits) {
      if (limit.expiresAt <= now) rateLimits.delete(key);
    }
  }, 60 * 60 * 1000).unref();
  server.listen(port, '0.0.0.0', () => {
    console.log(`AquaAtlas API đang chạy tại cổng ${port}; PostgreSQL đã kết nối.`);
    if (!process.env.ADMIN_PASSWORD) console.warn('Đang dùng mật khẩu admin demo. Hãy đặt ADMIN_PASSWORD trước khi triển khai công khai.');
  });
}

process.on('SIGTERM', () => {
  server.close(() => pool.end().finally(() => process.exit(0)));
});

start().catch((error) => {
  console.error('Không thể khởi động backend:', error);
  process.exit(1);
});
