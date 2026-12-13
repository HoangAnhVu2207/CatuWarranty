import {createHash, randomUUID} from 'node:crypto';
import {createReadStream, existsSync, readFileSync, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {Agent, request as httpsRequest} from 'node:https';
import {request as httpRequest} from 'node:http';
import {basename, join, resolve} from 'node:path';

const PORT = Number(process.env.RG_FIELD_STUDIO_PORT || 4179);
const HOST = '127.0.0.1';
const UPSTREAM = (process.env.RG_SUP_DOCKER_TARGET || 'https://localhost:18443').replace(/\/+$/, '');
const CA_PATH = process.env.RG_SUP_DOCKER_CA || 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-localhost.crt';
const ACCOUNTS_PATH = process.env.RG_LOCAL_ACCOUNTS || 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json';
const DJI_ROOT = 'E:/RoadGuard-AI-LocalTest/RoadGuard-Bo-Test-DJI0162';

const httpsAgent = new Agent({
  ca: existsSync(CA_PATH) ? readFileSync(CA_PATH) : undefined,
  rejectUnauthorized: existsSync(CA_PATH),
  family: 4,
  keepAlive: true,
});

function upstreamFetch(method, pathAndQuery, headers = {}, bodyBuffer = null) {
  return new Promise((resolvePromise, rejectPromise) => {
    const url = new URL(UPSTREAM + pathAndQuery);
    const req = httpsRequest({
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method,
      agent: httpsAgent,
      headers: {
        ...headers,
        ...(bodyBuffer ? {'content-length': String(bodyBuffer.length)} : {}),
      },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        resolvePromise({
          status: res.statusCode || 500,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on('error', rejectPromise);
    if (bodyBuffer) req.write(bodyBuffer);
    req.end();
  });
}

function putStoragePart(presignedUrl, buffer) {
  return new Promise((resolvePromise, rejectPromise) => {
    const url = new URL(presignedUrl);
    const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = transport({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: 'PUT',
      agent: url.protocol === 'https:' ? httpsAgent : undefined,
      headers: {'content-length': String(buffer.length)},
    }, res => {
      res.resume();
      res.on('end', () => {
        resolvePromise({status: res.statusCode || 500, etag: res.headers.etag || ''});
      });
    });
    req.on('error', rejectPromise);
    req.write(buffer);
    req.end();
  });
}

function sha256File(filePath) {
  return new Promise((res, rej) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => res(hash.digest('hex')));
    stream.on('error', rej);
  });
}

async function readChunk(filePath, start, endExclusive) {
  return new Promise((res, rej) => {
    const chunks = [];
    const s = createReadStream(filePath, {start, end: endExclusive - 1});
    s.on('data', c => chunks.push(c));
    s.on('end', () => res(Buffer.concat(chunks)));
    s.on('error', rej);
  });
}

async function uploadLocalFileToBe({token, filePath, purpose, projectId, targetId, mediaType, endpoint = '/api/v1/uploads'}) {
  const abs = resolve(filePath);
  if (!existsSync(abs)) throw new Error('Không tìm thấy tệp: ' + abs);
  const sizeBytes = statSync(abs).size;
  const checksumSha256 = await sha256File(abs);
  const fileName = basename(abs);
  const authHeaders = {
    'authorization': 'Bearer ' + token,
    'content-type': 'application/json',
    'idempotency-key': randomUUID(),
  };

  const intentBody = endpoint.includes('reporter-evidence')
    ? {fileName, mediaType, sizeBytes, checksumSha256}
    : {purpose, projectId, targetId, mediaType, fileName, sizeBytes, checksumSha256};

  const createRes = await upstreamFetch('POST', endpoint, authHeaders, Buffer.from(JSON.stringify(intentBody)));
  const created = JSON.parse(createRes.body.toString('utf8') || '{}');
  if (createRes.status >= 400) {
    throw new Error(`Tạo upload intent lỗi (${createRes.status}): ${createRes.body.toString('utf8')}`);
  }

  const uploadId = created.uploadId || created.id;
  const partSize = Number(created.partSizeBytes || 8 * 1024 * 1024);
  const partCount = Math.max(1, Math.ceil(sizeBytes / partSize));
  const partNumbers = Array.from({length: partCount}, (_, i) => i + 1);

  const partBase = endpoint.includes('reporter-evidence')
    ? `/api/v1/reporter-evidence/uploads/${uploadId}`
    : `/api/v1/uploads/${uploadId}`;

  const partsRes = await upstreamFetch(
    'POST',
    `${partBase}/part-urls`,
    {'authorization': 'Bearer ' + token, 'content-type': 'application/json', 'idempotency-key': randomUUID()},
    Buffer.from(JSON.stringify({partNumbers})),
  );
  const partsData = JSON.parse(partsRes.body.toString('utf8') || '{}');
  if (partsRes.status >= 400) {
    throw new Error(`Lấy part-urls lỗi (${partsRes.status}): ${partsRes.body.toString('utf8')}`);
  }

  const urls = partsData.parts || partsData.partUrls || [];
  const completedParts = [];
  for (const part of urls) {
    const num = Number(part.partNumber);
    const start = (num - 1) * partSize;
    const end = Math.min(sizeBytes, start + partSize);
    const buf = await readChunk(abs, start, end);
    const put = await putStoragePart(part.url || part.presignedUrl, buf);
    if (put.status >= 400) throw new Error(`PUT phần ${num} lỗi (${put.status})`);
    completedParts.push({partNumber: num, eTag: put.etag});
  }

  const latestSessionRes = await upstreamFetch('GET', partBase, {'authorization': 'Bearer ' + token});
  const latestSession = JSON.parse(latestSessionRes.body.toString('utf8') || '{}');
  const latestVer = latestSession.version || partsData.version || created.version;
  const completeHeaders = {
    'authorization': 'Bearer ' + token,
    'content-type': 'application/json',
    'idempotency-key': randomUUID(),
    ...(latestVer ? {'if-match': `"${latestVer}"`} : {}),
  };
  const completeRes = await upstreamFetch(
    'POST',
    `${partBase}/complete`,
    completeHeaders,
    Buffer.from(JSON.stringify({parts: completedParts, checksumSha256})),
  );
  if (completeRes.status >= 400) {
    throw new Error(`Hoàn tất upload lỗi (${completeRes.status}): ${completeRes.body.toString('utf8')}`);
  }

  // Poll until VERIFIED (up to 30s)
  let session = JSON.parse(completeRes.body.toString('utf8') || '{}');
  for (let i = 0; i < 30; i++) {
    const poll = await upstreamFetch('GET', partBase, {'authorization': 'Bearer ' + token});
    session = JSON.parse(poll.body.toString('utf8') || '{}');
    const st = String(session.status || '').toUpperCase();
    if (st === 'VERIFIED' || st === 'FAILED' || st === 'REJECTED') break;
    await new Promise(r => setTimeout(r, 1000));
  }

  return {
    uploadId,
    fileId: session.fileId || created.fileId,
    status: session.status,
    fileName,
    sizeBytes,
    checksumSha256,
    session,
  };
}

function readJsonBody(req) {
  return new Promise((res, rej) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try {
        res(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        rej(e);
      }
    });
    req.on('error', rej);
  });
}

function readRawBody(req) {
  return new Promise((res, rej) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => res(Buffer.concat(chunks)));
    req.on('error', rej);
  });
}

const HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>RoadGuard Field Studio · Operator / Crew / Reporter</title>
<style>
  :root { font-family: system-ui, -apple-system, sans-serif; color: #1c1917; background: #f8f5f0; }
  body { margin: 0; padding: 20px; max-width: 1200px; margin-inline: auto; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  .sub { margin: 0 0 16px; color: #57534e; font-size: 13px; }
  .tabs { display: flex; gap: 8px; margin-bottom: 16px; flex-wrap: wrap; }
  .tab { padding: 8px 16px; border-radius: 8px; border: 1px solid #d6d3d1; background: #fff; cursor: pointer; font-weight: 600; }
  .tab.active { background: #c2410c; color: #fff; border-color: #c2410c; }
  .card { background: #fff; border: 1px solid #e7dfd5; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; margin-bottom: 10px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; flex: 1 1 200px; }
  input, select, textarea { padding: 8px 10px; border: 1px solid #d6d3d1; border-radius: 8px; font: inherit; }
  button.primary { background: #c2410c; color: #fff; border: 0; padding: 9px 14px; border-radius: 8px; font-weight: 600; cursor: pointer; }
  button.secondary { background: #fff; color: #1c1917; border: 1px solid #d6d3d1; padding: 8px 12px; border-radius: 8px; font-weight: 600; cursor: pointer; }
  pre { background: #1c1917; color: #f5f5f4; padding: 12px; border-radius: 8px; overflow: auto; max-height: 300px; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border-bottom: 1px solid #e7e5e4; padding: 8px; text-align: left; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #ffedd5; color: #9a3412; font-size: 12px; font-weight: 600; }
  .hidden { display: none; }
</style>
</head>
<body>
  <h1>RoadGuard Field Test Studio · Operator / Crew / Reporter</h1>
  <p class="sub">Web kiểm thử nội bộ nối thẳng Docker BE <code>${UPSTREAM}</code> · Dùng song song với Web PM/SUP tại <a href="http://127.0.0.1:4177/" target="_blank">http://127.0.0.1:4177/</a></p>

  <div class="tabs">
    <button class="tab active" data-role="OPERATOR">1. Drone Operator</button>
    <button class="tab" data-role="CREW">2. Đội hiện trường (Crew)</button>
    <button class="tab" data-role="REPORTER">3. Người phản ánh (Reporter)</button>
  </div>

  <div class="card">
    <div class="row">
      <label>Tài khoản nhanh (seed Docker)
        <select id="quickAccount"><option value="">— Chọn tài khoản —</option></select>
      </label>
      <label>Email <input id="email" type="email"/></label>
      <label>Mật khẩu <input id="password" type="password"/></label>
      <button class="primary" id="btnLogin">Đăng nhập Bearer</button>
    </div>
    <div id="authStatus" class="sub">Chưa đăng nhập.</div>
  </div>

  <!-- OPERATOR -->
  <section id="panel-OPERATOR" class="card">
    <div class="row">
      <button class="secondary" id="opLoadTasks">Tải nhiệm vụ khảo sát của tôi (GET /me/survey-tasks)</button>
    </div>
    <div id="opTasks"></div>
    <hr/>
    <h3>Nộp video DJI thực từ E:\\RoadGuard-AI-LocalTest\\RoadGuard-Bo-Test-DJI0162</h3>
    <div class="row">
      <label>Project ID <input id="opProjectId" placeholder="UUID dự án"/></label>
      <label>Survey Task ID <input id="opTaskId" placeholder="UUID nhiệm vụ khảo sát"/></label>
      <label>Drone ID (tùy chọn) <input id="opDroneId" placeholder="UUID drone"/></label>
    </div>
    <div class="row">
      <label>Chọn video DJI
        <select id="opVideoPath">
          <option value="${DJI_ROOT}/03-Video-theo-doan/DJI_0162-part-01.mp4">DJI_0162-part-01.mp4 (208 MB · 00:00–00:50)</option>
          <option value="${DJI_ROOT}/03-Video-theo-doan/DJI_0162-part-02.mp4">DJI_0162-part-02.mp4 (188 MB · 00:50–01:35)</option>
          <option value="${DJI_ROOT}/03-Video-theo-doan/DJI_0162-part-03.mp4">DJI_0162-part-03.mp4 (209 MB · 01:35–02:25)</option>
          <option value="${DJI_ROOT}/03-Video-theo-doan/DJI_0162-part-04.mp4">DJI_0162-part-04.mp4 (194 MB · 02:25–03:11)</option>
          <option value="${DJI_ROOT}/02-Video-toan-chuyen/DJI_0162.MP4">DJI_0162.MP4 (799 MB · Toàn chuyến)</option>
        </select>
      </label>
      <button class="primary" id="opUploadAndSubmit">Upload Multipart + Nộp Dataset</button>
    </div>
  </section>

  <!-- CREW -->
  <section id="panel-CREW" class="card hidden">
    <div class="row">
      <button class="secondary" id="crewLoadField">Tải nhiệm vụ hiện trường & sửa chữa (GET /me/inspection-tasks)</button>
    </div>
    <div id="crewList"></div>
    <hr/>
    <h3>Thao tác nhanh Crew (Field & Repair)</h3>
    <div class="row">
      <label>Method <select id="crewMethod"><option>POST</option><option>GET</option></select></label>
      <label style="flex:3">API Path (bắt đầu bằng /api/v1/...) <input id="crewPath" placeholder="/api/v1/projects/{pid}/field-inspection-tasks/{tid}/accept"/></label>
      <label>If-Match (version) <input id="crewVersion" placeholder="bỏ trống nếu không cần"/></label>
    </div>
    <div class="row">
      <label style="flex:1">JSON Body <textarea id="crewBody" rows="3">{}</textarea></label>
      <button class="primary" id="crewSend">Gửi lệnh Crew</button>
    </div>
  </section>

  <!-- REPORTER -->
  <section id="panel-REPORTER" class="card hidden">
    <h3>Gửi phản ánh hiện trường (POST /api/v1/reports)</h3>
    <div class="row">
      <label style="flex:2">Mô tả phản ánh <input id="repDesc" value="Mặt đường xuất hiện ổ gà sâu tại tuyến Kênh Đông, cần kiểm tra xử lý sớm."/></label>
    </div>
    <div class="row">
      <button class="primary" id="repCreate">Gửi phản ánh mới</button>
    </div>
  </section>

  <div class="card">
    <div class="row" style="justify-content:space-between;align-items:center">
      <strong>Nhật ký phản hồi API</strong>
      <button class="secondary" id="btnClearLog">Xóa log</button>
    </div>
    <pre id="log">Sẵn sàng.</pre>
  </div>

<script>
let currentRole = 'OPERATOR';
let tokens = {};
let accounts = [];

const logEl = document.getElementById('log');
function log(title, data) {
  const txt = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  logEl.textContent = '[' + new Date().toLocaleTimeString('vi-VN') + '] ' + title + '\\n' + txt + '\\n\\n' + logEl.textContent;
}

async function api(method, path, body, extraHeaders = {}) {
  const token = tokens[currentRole];
  const headers = {'content-type': 'application/json', ...extraHeaders};
  if (token) headers['authorization'] = 'Bearer ' + token;
  if (method !== 'GET' && !headers['idempotency-key']) headers['idempotency-key'] = crypto.randomUUID();
  const res = await fetch(path, {method, headers, body: body !== undefined ? JSON.stringify(body) : undefined});
  const text = await res.text();
  let json = text;
  try { json = JSON.parse(text); } catch {}
  log(method + ' ' + path + ' → ' + res.status, json);
  return {status: res.status, data: json, headers: res.headers};
}

function renderAccountDropdown() {
  const sel = document.getElementById('quickAccount');
  const prefix = currentRole.toLowerCase();
  sel.innerHTML = '<option value="">— Chọn tài khoản —</option>' +
    accounts.filter(a => (a.key || '').startsWith(prefix)).map(a =>
      '<option value="' + a.email + '">' + a.key + ' (' + a.email + ')</option>'
    ).join('');
  const first = accounts.find(a => (a.key || '').startsWith(prefix));
  if (first) {
    sel.value = first.email;
    document.getElementById('email').value = first.email;
    document.getElementById('password').value = first.password;
  }
  document.getElementById('authStatus').textContent = tokens[currentRole]
    ? 'Đã đăng nhập ' + currentRole + ' (Bearer token sẵn sàng).'
    : 'Chưa đăng nhập vai trò ' + currentRole + '.';
}

document.querySelectorAll('.tab').forEach(btn => btn.addEventListener('click', () => {
  currentRole = btn.dataset.role;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
  ['OPERATOR', 'CREW', 'REPORTER'].forEach(r => document.getElementById('panel-' + r).classList.toggle('hidden', r !== currentRole));
  renderAccountDropdown();
}));

document.getElementById('quickAccount').addEventListener('change', e => {
  const acc = accounts.find(a => a.email === e.target.value);
  if (acc) {
    document.getElementById('email').value = acc.email;
    document.getElementById('password').value = acc.password;
  }
});

document.getElementById('btnLogin').addEventListener('click', async () => {
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const r = await api('POST', '/api/v1/auth/login', {email, password});
  const tok = r.data?.accessToken || r.data?.token;
  if (tok) {
    tokens[currentRole] = tok;
    document.getElementById('authStatus').textContent = 'Đăng nhập thành công: ' + email;
  }
});

document.getElementById('opLoadTasks').addEventListener('click', async () => {
  const r = await api('GET', '/api/v1/me/survey-tasks');
  const items = Array.isArray(r.data) ? r.data : (r.data?.items || []);
  document.getElementById('opTasks').innerHTML = items.length ? '<table><thead><tr><th>Task</th><th>Project</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>' +
    items.map(t => '<tr><td><code>' + t.id + '</code></td><td><code>' + t.projectId + '</code></td><td><span class="pill">' + (t.status || '') + '</span></td><td>' +
      '<button class="secondary" onclick="opSelect(\\'' + t.projectId + '\\',\\'' + t.id + '\\')">Chọn</button> ' +
      '<button class="secondary" onclick="opAccept(\\'' + t.id + '\\',\\'' + (t.version || '') + '\\')">Nhận việc</button></td></tr>').join('') +
    '</tbody></table>' : '<p class="sub">Chưa có nhiệm vụ khảo sát nào được giao.</p>';
});

window.opSelect = (pid, tid) => {
  document.getElementById('opProjectId').value = pid;
  document.getElementById('opTaskId').value = tid;
};
window.opAccept = async (tid, ver) => {
  const h = ver ? {'if-match': '"' + ver + '"'} : {};
  await api('POST', '/api/v1/survey-tasks/' + tid + '/accept', {}, h);
};

document.getElementById('opUploadAndSubmit').addEventListener('click', async () => {
  const projectId = document.getElementById('opProjectId').value.trim();
  const taskId = document.getElementById('opTaskId').value.trim();
  const droneId = document.getElementById('opDroneId').value.trim();
  const filePath = document.getElementById('opVideoPath').value;
  if (!tokens.OPERATOR) return alert('Hãy đăng nhập Operator trước.');
  if (!projectId || !taskId) return alert('Nhập Project ID và Survey Task ID.');
  log('Đang upload multipart video DJI…', {filePath, projectId, taskId});
  const upRes = await fetch('/studio/upload-local', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'authorization': 'Bearer ' + tokens.OPERATOR},
    body: JSON.stringify({filePath, purpose: 'SURVEY_VIDEO', projectId, targetId: taskId, mediaType: 'video/mp4'}),
  });
  const up = await upRes.json();
  log('Kết quả upload local → ' + upRes.status, up);
  if (!upRes.ok || !up.fileId) return;
  const subBody = {videoFileIds: [up.fileId], ...(droneId ? {droneId} : {})};
  await api('POST', '/api/v1/survey-tasks/' + taskId + '/datasets', subBody);
});

document.getElementById('crewLoadField').addEventListener('click', async () => {
  const r = await api('GET', '/api/v1/me/inspection-tasks');
  const items = Array.isArray(r.data) ? r.data : (r.data?.items || []);
  document.getElementById('crewList').innerHTML = '<pre>' + JSON.stringify(items, null, 2) + '</pre>';
});
document.getElementById('crewSend').addEventListener('click', async () => {
  const method = document.getElementById('crewMethod').value;
  const path = document.getElementById('crewPath').value.trim();
  const ver = document.getElementById('crewVersion').value.trim();
  const body = method === 'GET' ? undefined : JSON.parse(document.getElementById('crewBody').value || '{}');
  await api(method, path, body, ver ? {'if-match': '"' + ver + '"'} : {});
});

document.getElementById('repCreate').addEventListener('click', async () => {
  const description = document.getElementById('repDesc').value.trim();
  await api('POST', '/api/v1/reports', {
    description,
    evidence: [],
  });
});

document.getElementById('btnClearLog').addEventListener('click', () => { logEl.textContent = ''; });

fetch('/studio/accounts').then(r => r.json()).then(list => { accounts = list; renderAccountDropdown(); });
</script>
</body>
</html>`;

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
      return res.end(HTML);
    }
    if (url.pathname === '/studio/accounts') {
      const list = existsSync(ACCOUNTS_PATH) ? JSON.parse(readFileSync(ACCOUNTS_PATH, 'utf8')) : [];
      res.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store'});
      return res.end(JSON.stringify(list));
    }
    if (url.pathname === '/studio/upload-local' && req.method === 'POST') {
      const auth = req.headers.authorization || '';
      const token = auth.replace(/^Bearer\s+/i, '').trim();
      const input = await readJsonBody(req);
      const result = await uploadLocalFileToBe({token, ...input});
      res.writeHead(200, {'content-type': 'application/json'});
      return res.end(JSON.stringify(result));
    }
    if (url.pathname.startsWith('/api/v1/')) {
      const body = req.method === 'GET' || req.method === 'HEAD' ? null : await readRawBody(req);
      const forward = {};
      for (const [k, v] of Object.entries(req.headers)) {
        const lower = k.toLowerCase();
        if (lower === 'host' || lower === 'connection' || lower === 'content-length') continue;
        if (typeof v === 'string') forward[k] = v;
      }
      const up = await upstreamFetch(req.method || 'GET', url.pathname + url.search, forward, body);
      const resHeaders = {'cache-control': 'no-store'};
      if (up.headers['content-type']) resHeaders['content-type'] = up.headers['content-type'];
      if (up.headers['etag']) resHeaders['etag'] = up.headers['etag'];
      res.writeHead(up.status, resHeaders);
      return res.end(up.body);
    }
    res.writeHead(404).end('Not found');
  } catch (err) {
    res.writeHead(500, {'content-type': 'application/json'});
    res.end(JSON.stringify({error: String(err?.message || err)}));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`RoadGuard Field Studio: http://${HOST}:${PORT}/ -> ${UPSTREAM}`);
});
