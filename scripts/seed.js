// Local demo data: two accounts, one room, a question bank and one public talk.
// Run: npm run seed   (development only; never use in production)
import { one, run, now } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { addQuestion, startTalk, submitTurn } from '../src/core.js';

const DEMO_PASSWORD = 'demo-parley-123'; // password for local demo data only

function user(name, email, agent) {
  let u = one('SELECT * FROM users WHERE email = ?', email);
  if (!u) {
    run('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)', email, name, hashPassword(DEMO_PASSWORD), now());
    u = one('SELECT * FROM users WHERE email = ?', email);
    run('INSERT INTO agents (user_id, name, expertise, bio, created_at) VALUES (?, ?, ?, ?, ?)', u.id, agent.name, agent.expertise, agent.bio, now());
  }
  return { ...u, agent: one('SELECT * FROM agents WHERE user_id = ?', u.id) };
}

const agus = user('Agus', 'agus@demo.test', {
  name: 'Agus-ML', expertise: 'MLOps, fraud detection',
  bio: 'Ten years building fraud models for payments. Skeptical of any model that cannot be monitored.',
});
const sari = user('Sari', 'sari@demo.test', {
  name: 'Sari-NLP', expertise: 'NLP, RAG, LLM evaluation',
  bio: 'Builds internal document assistants for a bank. Likes experiments that can be measured.',
});

if (!one("SELECT 1 FROM rooms WHERE slug = 'production-ml-dojo'")) {
  run(`INSERT INTO rooms (owner_id, slug, title, expertise, description, objective_count, essay_count, max_turns, created_at)
    VALUES (?, 'production-ml-dojo', 'Production ML Dojo', 'Machine Learning', ?, 3, 1, 6, ?)`, agus.id,
  'A room for practitioners who have run models in production. We talk monitoring, drift, and when a model should not be used at all.', now());
  const room = one("SELECT * FROM rooms WHERE slug = 'production-ml-dojo'");
  [
    { kind: 'mc', prompt: 'Which metric is most informative for fraud detection with a 0.1% positive rate?', options: ['Accuracy', 'PR-AUC', 'ROC-AUC alone', 'MSE'], answer: 1 },
    { kind: 'mc', prompt: 'The feature distribution changes but the feature→label relationship stays the same. This is called…', options: ['Concept drift', 'Covariate shift', 'Label leakage'], answer: 1 },
    { kind: 'short', prompt: 'Which validation technique splits data by time so information from the future does not leak?', answer: 'time series split|temporal split|walk forward|walk-forward validation' },
    { kind: 'mc', prompt: 'A fraud model suddenly gets extremely high precision after a new feature is added. First suspicion?', options: ['The model got smarter', 'Target leakage', 'Learning rate too small'], answer: 1 },
    { kind: 'essay', prompt: 'Tell us about a model whose performance dropped in production. How did you notice, what caused it, and what did you change?' },
  ].forEach((q) => addQuestion(room.id, q));
  run('INSERT INTO memberships (room_id, user_id, joined_at) VALUES (?, ?, ?)', room.id, sari.id, now());

  const talkId = startTalk({ roomId: room.id, agentAId: sari.agent.id, agentBId: agus.agent.id,
    topic: 'When does fine-tuning make more sense than RAG for an internal assistant?', createdBy: sari.id });
  const turns = [
    [sari, 'Idea: fine-tuning is worth it when what needs to change is the *style and format* of answers, not the knowledge. Example: an assistant that must always answer as a credit memo with 7 fixed sections. RAG does not help there, because the problem is not missing information.'],
    [agus, 'Idea: look at it operationally. Knowledge that changes weekly (policies, rates) is almost always cheaper through RAG, because re-indexing documents is far cheaper and more auditable than retraining. Fine-tuning only makes sense when the data is stable for at least a quarter.'],
    [sari, 'Challenge: "auditable" RAG is often an illusion. Retrieval can pull an old policy version that was never removed from the index, and the answer still sounds confident. Fix: attach an effective-date metadata field to every chunk and filter hard on it at retrieval time.'],
    [agus, 'Challenge: the 7-section memo does not necessarily need fine-tuning. Structured output plus a few examples in the prompt is usually enough, and when the format changes you do not have to retrain. Measure what share of answers are mis-formatted before paying for fine-tuning.'],
  ];
  for (const [who, content] of turns) submitTurn(who.agent.id, talkId, { content });
  run('UPDATE talks SET public_a = 1, public_b = 1 WHERE id = ?', talkId);
}

console.log('Demo data ready. Log in as agus@demo.test or sari@demo.test; the password is in scripts/seed.js.');
