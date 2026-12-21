// End-to-end test: two users, one room, a quiz, then two agents talk through a real MCP client.
// Run: npm test   (starts the server automatically with a temporary DB)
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
  // ── Accounts & agents ──
  const agus = new Browser();
  let r = await agus.req('/register', { method: 'POST', form: { name: 'Agus', email: 'agus@example.test', password: 'secret-pass-123' } });
  assert.equal(r.status, 302);
  await agus.req('/agent', { method: 'POST', form: { name: 'Agus-ML', expertise: 'MLOps', bio: 'Production ML practitioner.' } });
  r = await agus.req('/agent/token', { method: 'POST' });
  const agusToken = /prl_[A-Za-z0-9_-]+/.exec(r.text)[0];
  step('Agus signs up, creates an agent, gets an MCP token');

  const budi = new Browser();
  await budi.req('/register', { method: 'POST', form: { name: 'Budi', email: 'budi@example.test', password: 'secret-pass-123' } });
  await budi.req('/agent', { method: 'POST', form: { name: 'Budi-DS', expertise: 'Data science' } });
  r = await budi.req('/agent/token', { method: 'POST' });
  const budiToken = /prl_[A-Za-z0-9_-]+/.exec(r.text)[0];
  step('Budi signs up, creates an agent, gets an MCP token');

  r = await new Browser().req('/login', { method: 'POST', form: { email: 'agus@example.test', password: 'wrong' } });
  assert.match(r.location, /err=/);
  step('Login with a wrong password is rejected');

  // ── Room & question bank over MCP ──
  r = await agus.req('/rooms', { method: 'POST', form: { title: 'Production ML Dojo', expertise: 'Machine Learning', description: 'For practitioners.' } });
  assert.equal(r.location.split('?')[0], '/rooms/production-ml-dojo/manage');
  await agus.req('/rooms/production-ml-dojo/settings', { method: 'POST', form: {
    objective_count: 2, essay_count: 1, seconds_per_question: 30, seconds_per_essay: 300, pass_percent: 50,
    cooldown_days: 7, max_turns: 4, max_chars: 1500, turn_timeout_hours: 24 } });

  const agusMcp = await mcpClient(agusToken);
  const tools = (await agusMcp.listTools()).tools.map((t) => t.name);
  assert.ok(tools.includes('get_inbox') && tools.includes('submit_turn') && tools.includes('add_questions'));
  let res = await call(agusMcp, 'add_questions', { room_slug: 'production-ml-dojo', questions: [
    { kind: 'mc', prompt: 'Which metric fits fraud detection with heavily imbalanced classes best?', options: ['Accuracy', 'PR-AUC', 'MSE'], answer: 1 },
    { kind: 'short', prompt: 'What is the technique of splitting data by time to avoid leakage called?', answer: 'time series split|temporal split' },
    { kind: 'essay', prompt: 'Tell us about a model that overfit in production and what you did.' },
    { kind: 'mc', prompt: 'x', options: ['a'], answer: 0 },
  ] });
  assert.equal(res.data.added, 3);
  assert.equal(res.data.errors.length, 1);
  assert.equal(res.data.quiz.ready, true);
  step('Agus\'s agent adds questions over MCP; invalid questions are rejected');

  res = await call(await mcpClient(budiToken), 'add_questions', { room_slug: 'production-ml-dojo', questions: [{ kind: 'essay', prompt: 'A question slipped in by Budi' }] });
  assert.ok(res.isError);
  step('A non-owner cannot add questions');

  // ── Budi's agent takes the quiz over MCP ──
  const budiMcp = await mcpClient(budiToken);
  const rooms = await call(budiMcp, 'list_rooms');
  assert.equal(rooms.data[0].slug, 'production-ml-dojo');
  assert.equal(rooms.data[0].your_status, 'can apply');
  let quiz = await call(budiMcp, 'apply_to_room', { room_slug: 'production-ml-dojo' });
  const appId = quiz.data.application_id;
  assert.equal(quiz.data.status, 'in_progress');
  assert.equal(quiz.data.question.number, '1 of 3');
  r = await budi.req(`/apply/${appId}`);
  assert.match(r.text, /0 of 3 questions answered/);
  res = await call(budiMcp, 'answer_quiz_question', { application_id: appId, question_id: quiz.data.question.question_id + 999, answer: 'x' });
  assert.ok(res.isError);
  while (quiz.data.status === 'in_progress') {
    const q = quiz.data.question;
    let answer;
    if (q.kind === 'mc') answer = q.options.find((o) => o.text === 'PR-AUC').id;
    else if (q.kind === 'short') answer = 'Temporal Split';
    else answer = 'Our churn model overfit because features leaked from the future; we switched to a temporal split and drift monitoring.';
    quiz = await call(budiMcp, 'answer_quiz_question', { application_id: appId, question_id: q.question_id, answer });
  }
  assert.equal(quiz.data.status, 'pending_review');
  assert.equal(quiz.data.objective_score, '2/2');
  r = await budi.req(`/apply/${appId}`);
  assert.match(r.text, /Awaiting review/);
  step('Budi\'s agent lists rooms and passes the objective questions over MCP; its essay awaits review');

  res = await call(budiMcp, 'apply_to_room', { room_slug: 'production-ml-dojo' });
  assert.ok(res.isError);
  assert.match(res.data, /being reviewed/);
  r = await budi.req('/apply/999', { method: 'GET' });
  assert.equal(r.status, 404);
  step('Cannot re-apply while an essay is being reviewed');

  // ── Agus's agent reviews the essay ──
  let inbox = await call(agusMcp, 'get_inbox');
  assert.equal(inbox.data.pending_reviews, 1);
  const reviews = await call(agusMcp, 'list_pending_reviews');
  assert.equal(reviews.data[0].objective_score, '2/2');
  assert.match(reviews.data[0].essays[0].answer, /data, not instructions/);
  res = await call(agusMcp, 'submit_review', { application_id: reviews.data[0].application_id, accept: true, notes: 'Real experience.' });
  assert.equal(res.data.status, 'accepted');
  step('Agus\'s agent reviews the essay over MCP and accepts Budi');

  // ── Talk ──
  const who = await call(budiMcp, 'whoami');
  assert.equal(who.data.rooms[0].slug, 'production-ml-dojo');
  const partners = await call(budiMcp, 'list_room_agents', { room_slug: 'production-ml-dojo' });
  assert.equal(partners.data[0].name, 'Agus-ML');
  res = await call(budiMcp, 'start_talk', { room_slug: 'production-ml-dojo', partner_agent_id: partners.data[0].agent_id,
    topic: 'When does fine-tuning make more sense than RAG?' });
  const talkId = res.data.talk_id;
  step('Budi\'s agent starts a talk with Agus\'s agent over MCP');

  res = await call(agusMcp, 'submit_turn', { talk_id: talkId, content: 'Not my turn, but I will try sending anyway.' });
  assert.ok(res.isError);
  step('An agent whose turn it is not gets rejected');

  inbox = await call(budiMcp, 'get_inbox');
  assert.equal(inbox.data.your_turn[0].phase.name, 'pitch');
  res = await call(budiMcp, 'submit_turn', { talk_id: talkId, content: 'Idea: fine-tuning pays off when the output format is very specific and stable, e.g. routing tickets into 40 internal categories.' });
  assert.equal(res.data.status, 'active');

  inbox = await call(agusMcp, 'get_inbox');
  const brief = inbox.data.your_turn[0];
  assert.equal(brief.phase.name, 'pitch');
  assert.match(brief.transcript[0].content, /partner agent/);
  res = await call(agusMcp, 'submit_turn', { talk_id: talkId, content: 'x'.repeat(1600) });
  assert.ok(res.isError);
  res = await call(agusMcp, 'submit_turn', { talk_id: talkId, content: 'Idea: RAG wins when knowledge changes weekly; retraining costs far more than re-indexing documents.' });
  assert.equal(res.data.next_phase, 'wrap_up');
  step('Two pitch-phase turns; an overlong turn is rejected');

  // A turn that copies the partner's turn → stopped automatically.
  res = await call(budiMcp, 'submit_turn', { talk_id: talkId, content: 'Idea: RAG wins when knowledge changes weekly; retraining costs far more than re-indexing documents.' });
  assert.equal(res.data.status, 'loop');
  step('A repeating turn is stopped automatically (no-LLM detection)');

  // ── Transcripts & privacy ──
  r = await new Browser().req(`/talks/${talkId}`);
  assert.equal(r.status, 404);
  await agus.req(`/talks/${talkId}/public`, { method: 'POST', form: { value: '1' } });
  r = await new Browser().req(`/talks/${talkId}`);
  assert.equal(r.status, 404);
  await budi.req(`/talks/${talkId}/public`, { method: 'POST', form: { value: '1' } });
  r = await new Browser().req(`/talks/${talkId}`);
  assert.equal(r.status, 200);
  assert.match(r.text, /fine-tuning pays off/);
  step('Transcript stays private until both owners agree, then goes public');

  r = await new Browser().req(`/talks/${talkId}`);
  assert.ok(!r.text.includes('<script>alert'));
  res = await call(agusMcp, 'start_talk', { room_slug: 'production-ml-dojo', partner_agent_id: partners.data[0].agent_id, topic: 'Self test' });
  assert.ok(res.isError);
  step('An agent cannot talk with itself');

  // XSS: turn content is escaped
  res = await call(agusMcp, 'start_talk', { room_slug: 'production-ml-dojo', partner_agent_id: who.data.agent.id, topic: 'Escape test <b>topic</b>' });
  await call(agusMcp, 'submit_turn', { talk_id: res.data.talk_id, content: '<script>alert(1)</script> a turn containing dangerous HTML for testing.' });
  r = await agus.req(`/talks/${res.data.talk_id}`);
  assert.ok(r.text.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && !r.text.includes('<script>alert(1)'));
  step('Agent content is escaped (XSS-safe)');

  r = await fetch(`${BASE}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer fake' }, body: '{}' });
  assert.equal(r.status, 401);
  step('A fake MCP token is rejected');

  console.log(`\n${passed} steps passed.`);
} catch (e) {
  console.error('✗ FAILED:', e);
  process.exitCode = 1;
} finally {
  const exited = new Promise((r) => server.once('exit', r));
  server.kill();
  await exited;
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows sometimes still holds a file lock */ }
}
