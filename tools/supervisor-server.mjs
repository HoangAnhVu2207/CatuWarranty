import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Agent} from 'node:https';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {allowsWrite, supervisorPreviewConfig} from './supervisor-capabilities.mjs';

// Cookies use a hostname scope. The separate Studio on localhost uses the backend names.
function renameCookies(values, names) {
  return values.flatMap(value => {
    const separator = value.indexOf('=');
    const name = names.get(value.slice(0, separator));
    return separator > 0 && name ? [name + value.slice(separator)] : [];
  });
}

function sendProblem(res, status, code, title) {
  res.writeHead(status, {'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify({type: 'about:blank', status, code, title}));
}

async function readProjectPdfIntent(req) {
  const length = Number(req.headers['content-length']);
  if (!Number.isInteger(length) || length < 1 || length > 4096 ||
      !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return;

  const chunks = [];
  try {
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const input = JSON.parse(body.toString('utf8'));
    const projectIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    if (input && Object.keys(input).length === 7 &&
        (input.purpose === 'DOCUMENT' || input.purpose === 'MAINTENANCE_BASIS') &&
        typeof input.projectId === 'string' && projectIdPattern.test(input.projectId) &&
        input.projectId === input.targetId && input.mediaType === 'application/pdf' &&
        typeof input.fileName === 'string' && input.fileName.trim() && input.fileName.length <= 255 &&
        Number.isSafeInteger(input.sizeBytes) && input.sizeBytes > 0 &&
        input.sizeBytes <= (input.purpose === 'MAINTENANCE_BASIS' ? 20 * 1024 * 1024 : 2147483647) &&
        typeof input.checksumSha256 === 'string' && /^[a-f0-9]{64}$/.test(input.checksumSha256)) {
      return body;
    }
  } catch {
    // Reject an incomplete or malformed upload intent without forwarding it.
  }
}

function trustedLocalhostTls() {
  const passphrase = randomBytes(32).toString('hex');
  try {
    // Use the same trusted localhost certificate as the Studio launcher. The PFX stays in memory.
    const encoded = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference = 'Stop'
      $now = Get-Date
      $personal = [System.Security.Cryptography.X509Certificates.X509Store]::new('My', 'CurrentUser')
      $trusted = [System.Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')
      try {
        $personal.Open('ReadOnly')
        $trusted.Open('ReadOnly')
        $cert = $personal.Certificates | Where-Object {
          $_.FriendlyName -eq 'ASP.NET Core HTTPS development certificate' -and
          $_.Subject -eq 'CN=localhost' -and $_.HasPrivateKey -and
          $_.NotBefore -le $now -and $_.NotAfter -gt $now -and $trusted.Certificates.Contains($_)
        } | Sort-Object NotAfter -Descending | Select-Object -First 1
        if (-not $cert) { throw 'Missing trusted localhost certificate' }
        $pfx = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx,
          $env:RG_SUP_DEMO_TLS_EXPORT_PASSPHRASE)
        [Console]::Write([Convert]::ToBase64String($pfx))
      } finally {
        $personal.Dispose()
        $trusted.Dispose()
      }
    `], {
      env: {...process.env, RG_SUP_DEMO_TLS_EXPORT_PASSPHRASE: passphrase},
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10_000,
    });
    return {pfx: Buffer.from(encoded, 'base64'), passphrase};
  } catch {
    throw Error('Preview HTTPS cần chứng chỉ localhost ASP.NET Core đã được Windows tin cậy.');
  }
}

export async function startSupervisorPreview(environment, demo = false, options = {}) {
  const config = supervisorPreviewConfig(environment, demo, Boolean(options.readOnly));
  const docker = environment === 'docker';
  const securePreview = demo || (docker && options.https);
  const namespace = docker && securePreview ? '__Host-RoadGuardSupDocker' : '__Host-RoadGuardSup';
  const cookieNames = new Map(['Session', 'Renewal', 'Csrf'].map(suffix => [namespace + suffix, '__Host-RoadGuard' + suffix]));
  const previewNames = new Map(Array.from(cookieNames, ([local, backend]) => [backend, local]));
  const host = options.host ?? (docker && !securePreview ? '127.0.0.1' : 'localhost');
  const port = options.port ?? (securePreview ? 8743 : docker ? 4177 : 4178);
  const dockerTarget = process.env.RG_SUP_DOCKER_TARGET || 'https://localhost:38443';
  if (docker && options.target === undefined && !/^https:\/\/localhost:\d{1,5}$/.test(dockerTarget)) {
    throw Error('RG_SUP_DOCKER_TARGET cần URL HTTPS localhost có cổng riêng.');
  }
  const target = options.target ?? (docker ? dockerTarget : 'https://roadguardsystem.tail79aea8.ts.net');
  const https = securePreview && options.target === undefined ? trustedLocalhostTls() : undefined;
  const agent = options.target === undefined ? new Agent(docker ? {
    ca: readFileSync(process.env.RG_SUP_DOCKER_CA || 'E:/RoadGuardTestsTemp/gps-proof-20261204/local-tls.crt'),
    family: 4,
    keepAlive: true,
  } : {keepAlive: true}) : undefined;
  let apiProxy;

  const server = await preview({
    root: fileURLToPath(new URL('../', import.meta.url)),
    // The proxy reports connection failures to the client without logging URLs or query strings.
    logLevel: 'silent',
    preview: {
      host, port, https, strictPort: true, cors: false,
      proxy: {
        '/api/v1/': {
          target, agent, secure: true, changeOrigin: true,
          configure(proxy) {
            apiProxy = proxy;
            proxy.on('proxyReq', (upstream, req) => {
              const cookies = (req.headers.cookie || '').split(';').map(value => value.trim());
              const selected = renameCookies(cookies, cookieNames);
              upstream.removeHeader('cookie');
              upstream.removeHeader('authorization');
              if (selected.length) upstream.setHeader('cookie', selected.join('; '));
            });
            proxy.on('proxyRes', upstream => {
              if (!upstream.headers['set-cookie']) return;
              const selected = renameCookies(upstream.headers['set-cookie'], previewNames);
              if (selected.length) upstream.headers['set-cookie'] = selected;
              else delete upstream.headers['set-cookie'];
            });
            proxy.on('error', (_error, _req, res) => {
              if (!res.headersSent && !res.writableEnded) {
                sendProblem(res, 502, 'preview_upstream_unavailable', 'Không kết nối được API RoadGuard.');
              }
            });
          },
        },
      },
    },
    plugins: [{
      name: 'supervisor-local',
      configurePreviewServer(previewServer) {
        previewServer.middlewares.use(async (req, res, next) => {
          const authority = `${host}:${previewServer.httpServer.address().port}`;
          const requestAuthority = req.headers[':authority'] ?? req.headers.host;
          if (requestAuthority !== authority || (req.headers.host && req.headers.host !== authority)) {
            return sendProblem(res, 403, 'preview_host_denied', 'Địa chỉ preview không hợp lệ.');
          }
          const path = req.url.split('?', 1)[0];
          if (!path.startsWith('/api/')) return next();

          res.setHeader('Cache-Control', 'no-store');
          const origin = `${https ? 'https' : 'http'}://${authority}`;
          const requestOrigin = req.headers.origin;
          const fetchSite = req.headers['sec-fetch-site'];
          if ((requestOrigin && requestOrigin !== origin) || fetchSite === 'cross-site' || fetchSite === 'same-site') {
            return sendProblem(res, 403, 'preview_origin_denied', 'Nguồn yêu cầu không thuộc preview này.');
          }
          if (path === '/api/preview-config') {
            if (req.method !== 'GET') {
              return sendProblem(res, 403, 'preview_operation_denied', 'Thao tác chưa được mở trong môi trường này.');
            }
            res.writeHead(200, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify(config));
          }
          if (!path.startsWith('/api/v1/')) {
            return sendProblem(res, 404, 'preview_route_not_found', 'Không tìm thấy API.');
          }
          if (req.method !== 'GET' && (requestOrigin !== origin || !allowsWrite(config.capabilities, req.method, path))) {
            return sendProblem(res, 403, 'preview_operation_denied', 'Thao tác chưa được mở trong môi trường này.');
          }
          if (req.method === 'POST' && path.toLowerCase() === '/api/v1/uploads') {
            const body = await readProjectPdfIntent(req);
            if (!body) return sendProblem(res, 403, 'preview_upload_intent_denied', 'Chỉ chấp nhận PDF thuộc dự án.');
            return apiProxy.web(req, res, {buffer: Readable.from([body])});
          }
          // The backend applies session, CSRF, project scope and record versions.
          next();
        });
      },
    }],
  });
  if (agent) server.httpServer.once('close', () => agent.destroy());
  return server;
}

if (import.meta.main) {
  const [environment = process.env.RG_SUP_ENV, flag, ...rest] = process.argv.slice(2);
  if ((flag && flag !== '--demo' && flag !== '--read-only' && !(environment === 'docker' && flag === '--https')) || rest.length) {
    throw Error('Chọn docker, docker --https, ubuntu, ubuntu --demo hoặc ubuntu --read-only.');
  }
  const server = await startSupervisorPreview(environment, flag === '--demo', {
    readOnly: flag === '--read-only',
    https: flag === '--https',
  });
  console.log(`Web Supervisor: ${server.resolvedUrls.local[0]}`);
}
