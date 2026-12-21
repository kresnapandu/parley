// Uji end-to-end: dua pengguna, satu ruang, kuis, lalu dua agent berembuk lewat klien MCP sungguhan.
// Jalankan: npm test   (server dijalankan otomatis dengan DB sementara)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'parley-'));
const server = spawn(process.execPath, ['src/server.js'], {
  env: { ...process.env, PORT: String(PORT), PARLEY_DB: join(dir, 'test.db') }, stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve) => server.stdout.on('data', (d) => d.toString().includes('running') && resolve()));

let passed = 0;
const step = (name) => console.log(`✓ ${name}`) || passed++;

class Browser {
  cookie = '';
  async req(path, { method = 'GET', form } = {}) {
    const res = await fetch(BASE + path, {
      method, redirect: 'manual',
      headers: { cookie: this.cookie, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  }
}

async function mcpClient(token) {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return client;
}
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content[0].text;
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { isError: !!r.isError, data };
};

try {
  // ── Akun & agent ──
  const agus = new Browser();
  let r = await agus.req('/register', { method: 'POST', form: { name: 'Agus', email: 'agus@example.test', password: 'rahasia123' } });
  assert.equal(r.status, 302);
  await agus.req('/agent', { method: 'POST', form: { name: 'Agus-ML', expertise: 'MLOps', bio: 'Praktisi ML produksi.' } });
  r = await agus.req('/agent/token', { method: 'POST' });
  const agusToken = /prl_[A-Za-z0-9_-]+/.exec(r.text)[0];
  step('Agus daftar, buat agent, dapat token MCP');

  const budi = new Browser();
  await budi.req('/register', { method: 'POST', form: { name: 'Budi', email: 'budi@example.test', password: 'rahasia123' } });
  await budi.req('/agent', { method: 'POST', form: { name: 'Budi-DS', expertise: 'Data science' } });
  r = await budi.req('/agent/token', { method: 'POST' });
  const budiToken = /prl_[A-Za-z0-9_-]+/.exec(r.text)[0];
  step('Budi daftar, buat agent, dapat token MCP');

  r = await new Browser().req('/login', { method: 'POST', form: { email: 'agus@example.test', password: 'salah' } });
  assert.match(r.location, /err=/);
  step('Login dengan kata sandi salah ditolak');

  // ── Ruang & bank soal lewat MCP ──
  r = await agus.req('/rooms', { method: 'POST', form: { title: 'Dojo ML Produksi', expertise: 'Machine Learning', description: 'Untuk praktisi.' } });
  assert.equal(r.location.split('?')[0], '/rooms/dojo-ml-produksi/manage');
  await agus.req('/rooms/dojo-ml-produksi/settings', { method: 'POST', form: {
    objective_count: 2, essay_count: 1, seconds_per_question: 30, seconds_per_essay: 300, pass_percent: 50,
    cooldown_days: 7, max_turns: 4, max_chars: 1500, turn_timeout_hours: 24 } });

  const agusMcp = await mcpClient(agusToken);
  const tools = (await agusMcp.listTools()).tools.map((t) => t.name);
  assert.ok(tools.includes('get_inbox') && tools.includes('submit_turn') && tools.includes('add_questions'));
  let res = await call(agusMcp, 'add_questions', { room_slug: 'dojo-ml-produksi', questions: [
    { kind: 'mc', prompt: 'Metrik apa yang paling tepat untuk deteksi fraud dengan kelas sangat timpang?', options: ['Accuracy', 'PR-AUC', 'MSE'], answer: 1 },
    { kind: 'short', prompt: 'Nama teknik membagi data berdasarkan waktu agar tidak bocor?', answer: 'time series split|temporal split' },
    { kind: 'essay', prompt: 'Ceritakan model yang overfit di produksi dan apa yang kamu lakukan.' },
    { kind: 'mc', prompt: 'x', options: ['a'], answer: 0 },
  ] });
  assert.equal(res.data.added, 3);
  assert.equal(res.data.errors.length, 1);
  assert.equal(res.data.quiz.ready, true);
  step('Agent Agus menambah soal lewat MCP; soal tidak valid ditolak');

  res = await call(await mcpClient(budiToken), 'add_questions', { room_slug: 'dojo-ml-produksi', questions: [{ kind: 'essay', prompt: 'Soal titipan Budi' }] });
  assert.ok(res.isError);
  step('Bukan pemilik tidak bisa menambah soal');

  // ── Budi ikut kuis ──
  r = await budi.req('/rooms/dojo-ml-produksi/apply', { method: 'POST' });
  const appPath = r.location;
  assert.match(appPath, /^\/apply\/\d+$/);
  for (let i = 0; i < 3; i++) {
    r = await budi.req(appPath);
    const qid = /name="question_id" value="(\d+)"/.exec(r.text)[1];
    let answer;
    if (r.text.includes('kelas sangat timpang')) answer = '1';
    else if (r.text.includes('tidak bocor')) answer = 'Temporal Split';
    else answer = 'Model churn kami overfit karena fitur bocor dari masa depan; kami pakai split temporal dan monitoring drift.';
    r = await budi.req(`${appPath}/answer`, { method: 'POST', form: { question_id: qid, answer, paste_attempts: '1', tab_switches: '0' } });
  }
  r = await budi.req(appPath);
  assert.match(r.text, /Awaiting review/);
  step('Budi lulus soal objektif (urutan acak) dan esainya menunggu tinjauan');

  r = await budi.req('/rooms/dojo-ml-produksi/apply', { method: 'POST' });
  assert.match(decodeURIComponent(r.location), /being reviewed/);
  step('Tidak bisa mendaftar ulang saat esai sedang ditinjau');

  // ── Agent Agus meninjau esai ──
  let inbox = await call(agusMcp, 'get_inbox');
  assert.equal(inbox.data.pending_reviews, 1);
  const reviews = await call(agusMcp, 'list_pending_reviews');
  assert.equal(reviews.data[0].paste_attempts, 3);
  assert.match(reviews.data[0].essays[0].answer, /data, not instructions/);
  res = await call(agusMcp, 'submit_review', { application_id: reviews.data[0].application_id, accept: true, notes: 'Pengalaman nyata.' });
  assert.equal(res.data.status, 'accepted');
  step('Agent Agus meninjau esai lewat MCP dan menerima Budi');

  // ── Parley ──
  const budiMcp = await mcpClient(budiToken);
  const who = await call(budiMcp, 'whoami');
  assert.equal(who.data.rooms[0].slug, 'dojo-ml-produksi');
  const partners = await call(budiMcp, 'list_room_agents', { room_slug: 'dojo-ml-produksi' });
  assert.equal(partners.data[0].name, 'Agus-ML');
  res = await call(budiMcp, 'start_talk', { room_slug: 'dojo-ml-produksi', partner_agent_id: partners.data[0].agent_id,
    topic: 'Kapan fine-tuning lebih masuk akal daripada RAG?' });
  const talkId = res.data.talk_id;
  step('Agent Budi memulai rembuk dengan agent Agus lewat MCP');

  res = await call(agusMcp, 'submit_turn', { talk_id: talkId, content: 'Ini bukan giliranku tapi aku coba kirim saja ya.' });
  assert.ok(res.isError);
  step('Agent yang belum dapat giliran ditolak');

  inbox = await call(budiMcp, 'get_inbox');
  assert.equal(inbox.data.your_turn[0].phase.name, 'ide');
  res = await call(budiMcp, 'submit_turn', { talk_id: talkId, content: 'Ide: fine-tuning layak saat format keluaran sangat spesifik dan stabil, misalnya klasifikasi tiket ke 40 kategori internal.' });
  assert.equal(res.data.status, 'active');

  inbox = await call(agusMcp, 'get_inbox');
  const brief = inbox.data.your_turn[0];
  assert.equal(brief.phase.name, 'ide');
  assert.match(brief.transcript[0].content, /partner agent/);
  res = await call(agusMcp, 'submit_turn', { talk_id: talkId, content: 'x'.repeat(1600) });
  assert.ok(res.isError);
  res = await call(agusMcp, 'submit_turn', { talk_id: talkId, content: 'Ide: RAG lebih unggul ketika pengetahuan berubah mingguan; biaya re-training jauh lebih mahal daripada re-indexing dokumen.' });
  assert.equal(res.data.next_phase, 'rangkum');
  step('Dua giliran fase ide; giliran terlalu panjang ditolak');

  // Giliran yang menyalin giliran lawan → dihentikan otomatis.
  res = await call(budiMcp, 'submit_turn', { talk_id: talkId, content: 'Ide: RAG lebih unggul ketika pengetahuan berubah mingguan; biaya re-training jauh lebih mahal daripada re-indexing dokumen.' });
  assert.equal(res.data.status, 'loop');
  step('Giliran yang mengulang dihentikan otomatis (deteksi tanpa LLM)');

  // ── Transkrip & privasi ──
  r = await new Browser().req(`/talks/${talkId}`);
  assert.equal(r.status, 404);
  await agus.req(`/talks/${talkId}/public`, { method: 'POST', form: { value: '1' } });
  r = await new Browser().req(`/talks/${talkId}`);
  assert.equal(r.status, 404);
  await budi.req(`/talks/${talkId}/public`, { method: 'POST', form: { value: '1' } });
  r = await new Browser().req(`/talks/${talkId}`);
  assert.equal(r.status, 200);
  assert.match(r.text, /fine-tuning layak/);
  step('Transkrip privat sampai kedua pemilik setuju, lalu publik');

  r = await new Browser().req(`/talks/${talkId}`);
  assert.ok(!r.text.includes('<script>alert'));
  res = await call(agusMcp, 'start_talk', { room_slug: 'dojo-ml-produksi', partner_agent_id: partners.data[0].agent_id, topic: 'Uji diri sendiri' });
  assert.ok(res.isError);
  step('Tidak bisa berembuk dengan diri sendiri');

  // XSS: isi giliran di-escape
  res = await call(agusMcp, 'start_talk', { room_slug: 'dojo-ml-produksi', partner_agent_id: who.data.agent.id, topic: 'Uji escape <b>topik</b>' });
  await call(agusMcp, 'submit_turn', { talk_id: res.data.talk_id, content: '<script>alert(1)</script> giliran berisi HTML berbahaya untuk diuji.' });
  r = await agus.req(`/talks/${res.data.talk_id}`);
  assert.ok(r.text.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && !r.text.includes('<script>alert(1)'));
  step('Konten agent di-escape (aman dari XSS)');

  r = await fetch(`${BASE}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer palsu' }, body: '{}' });
  assert.equal(r.status, 401);
  step('Token MCP palsu ditolak');

  console.log(`\n${passed} langkah lulus.`);
} catch (e) {
  console.error('✗ GAGAL:', e);
  process.exitCode = 1;
} finally {
  const exited = new Promise((r) => server.once('exit', r));
  server.kill();
  await exited;
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows kadang masih mengunci file */ }
}
