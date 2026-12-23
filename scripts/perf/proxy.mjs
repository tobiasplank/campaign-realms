/**
 * A front server for measuring (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase P1): speaks HTTP/2 with TLS and compresses like the servers in front
 * of the live site do, and passes everything on to the local production
 * build. Without it a measurement would load files at three times their size.
 *
 * With `--phone` it listens on this device's address in the home network
 * instead, adds a small script to every page that reports the largest
 * content, the slowest reaction and the layout shift, and writes the reports
 * to phone.jsonl. Only paths and times are written, never contents.
 *
 * Run: node scripts/perf/proxy.mjs [--phone] (port PERF_PROXY_PORT, 4340)
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createSecureServer } from 'node:http2';
import { request } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { constants, createBrotliCompress, createGzip } from 'node:zlib';
import { BASE, OUT } from './common.mjs';

const PORT = Number(process.env.PERF_PROXY_PORT ?? 4340);
const PHONE = process.argv.includes('--phone');
const target = new URL(BASE);
const lan = Object.values(networkInterfaces()).flat().find((entry) => entry.family === 'IPv4' && !entry.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(entry.address))?.address;

const keyPath = join(OUT, PHONE ? 'phone-key.pem' : 'proxy-key.pem');
const certPath = join(OUT, PHONE ? 'phone-cert.pem' : 'proxy-cert.pem');
if (!existsSync(certPath)) {
  const names = ['DNS:localhost', 'IP:127.0.0.1', ...(lan ? [`IP:${lan}`] : [])].join(',');
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30', '-subj', '/CN=perf', '-addext', `subjectAltName=${names}`, '-keyout', keyPath, '-out', certPath]);
  if (made.status !== 0) throw new Error('openssl could not make a certificate.');
}

const COMPRESSED = /^(text\/(?!event-stream)|application\/(javascript|json|manifest)|image\/svg)/;

/** Runs in the page: reports what the browser itself measures when the page is left or hidden */
const REPORTER = `<script>(()=>{const r={path:location.pathname,lcp:0,cls:0,inp:0,ready:0,long:0};
const see=(type,run,more)=>{try{new PerformanceObserver((l)=>l.getEntries().forEach(run)).observe({type,buffered:true,...more})}catch{}};
see('largest-contentful-paint',(e)=>{r.lcp=e.startTime});
see('layout-shift',(e)=>{if(!e.hadRecentInput)r.cls+=e.value});
see('event',(e)=>{if(e.interactionId)r.inp=Math.max(r.inp,e.duration)},{durationThreshold:16});
see('longtask',(e)=>{r.long+=e.duration;});
see('resource',(e)=>{if(e.name.includes('/api/')&&!e.name.includes('/api/events')&&!r.touched)r.ready=Math.max(r.ready,e.responseEnd)});
addEventListener('pointerdown',()=>{r.touched=true},{capture:true});
const send=()=>navigator.sendBeacon('/__perf',JSON.stringify({...r,ua:navigator.userAgent}));
addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')send()});})()</script>`;

const server = createSecureServer({ key: readFileSync(keyPath), cert: readFileSync(certPath), allowHTTP1: true }, (req, res) => {
  if (PHONE && req.url === '/__perf' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { if (body.length < 4096) body += chunk; });
    req.on('end', () => {
      try {
        const report = JSON.parse(body);
        appendFileSync(join(OUT, 'phone.jsonl'), `${JSON.stringify(report)}\n`);
        console.log(`[perf] ${report.path} LCP ${Math.round(report.lcp)} ms, INP ${Math.round(report.inp)} ms, CLS ${report.cls.toFixed(3)}, data ${Math.round(report.ready)} ms`);
      } catch {
        // Not a report
      }
      res.writeHead(204);
      res.end();
    });
    return;
  }
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !name.startsWith(':') && name !== 'connection'));
  // The application sees its own address, so its origin check stays on
  headers.host = target.host;
  if (headers.origin) headers.origin = target.origin;
  if (headers.referer) headers.referer = headers.referer.replace(/^https:\/\/[^/]+/, target.origin);
  delete headers['accept-encoding'];
  const upstream = request({ hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers }, (answer) => {
    const out = { ...answer.headers };
    for (const name of ['connection', 'keep-alive', 'transfer-encoding']) delete out[name];
    if (typeof out.location === 'string') out.location = out.location.replace(target.origin, '');
    const type = String(out['content-type'] ?? '');
    const page = PHONE && type.startsWith('text/html');
    const accepts = String(req.headers['accept-encoding'] ?? '');
    const encoding = req.method === 'HEAD' || answer.statusCode === 304 || !COMPRESSED.test(type) ? null : accepts.includes('br') ? 'br' : accepts.includes('gzip') ? 'gzip' : null;
    if (encoding || page) delete out['content-length'];
    if (encoding) out['content-encoding'] = encoding;
    res.writeHead(answer.statusCode, out);
    const body = encoding === 'br' ? createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 }, flush: constants.BROTLI_OPERATION_FLUSH }) : encoding === 'gzip' ? createGzip({ level: 6, flush: constants.Z_SYNC_FLUSH }) : null;
    if (body) body.pipe(res);
    const sink = body ?? res;
    if (page) {
      // After <head>, never before the doctype (the page would fall into quirks mode)
      let head = '';
      answer.setEncoding('utf8');
      answer.on('data', (chunk) => {
        if (head === null) return void sink.write(chunk);
        head += chunk;
        const at = head.search(/<head[^>]*>/);
        if (at === -1) return;
        const end = head.indexOf('>', at) + 1;
        sink.write(head.slice(0, end) + REPORTER + head.slice(end));
        head = null;
      });
      answer.on('end', () => sink.end(head ?? ''));
    } else {
      answer.pipe(sink);
    }
    answer.on('error', () => res.destroy?.());
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
});
server.on('sessionError', () => {});
const address = PHONE ? lan : '127.0.0.1';
if (!address) throw new Error('This device has no address in a home network.');
server.listen(PORT, address, () => console.log(`[perf] https://${PHONE ? address : 'localhost'}:${PORT} -> ${BASE}`));
