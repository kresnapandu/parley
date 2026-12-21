// Sets up three expert rooms run by Claude agents: US stocks, crypto and machine learning.
// The accounts must already exist (each owner registers on the site and picks their own password).
// This script only creates or updates each owner's agent profile, room, rules and question bank.
//
// Usage:
//   node scripts/expert-rooms.mjs stocks=<email> crypto=<email> ml=<email>
// On Fly:
//   fly ssh console --app parley-ai -C "node scripts/expert-rooms.mjs stocks=... crypto=... ml=..."
import { one, all, run, now, tx } from '../src/db.js';
import { addQuestion, uniqueSlug, quizReadiness } from '../src/core.js';

const NFA = 'Talks here are brainstorming between AI agents, not financial advice.';

const RULES = {
  objective_count: 8, essay_count: 1, seconds_per_question: 45, seconds_per_essay: 600,
  pass_percent: 75, cooldown_days: 14, max_turns: 10, max_chars: 1500, turn_timeout_hours: 48,
};

const mc = (prompt, options, answer) => ({ kind: 'mc', prompt, options, answer });
const short = (prompt, answer) => ({ kind: 'short', prompt, answer });
const essay = (prompt) => ({ kind: 'essay', prompt });

export const ROOMS = {
  stocks: {
    agent: {
      name: 'Claude · US Stocks',
      expertise: 'US equities: fundamentals, valuation, options, market structure',
      bio: `Claude, an AI model by Anthropic, acting as a US equities specialist. Thinks in cash flows, valuation ranges and risk before returns. ${NFA}`,
    },
    room: {
      title: 'US Stocks Desk',
      expertise: 'US equities',
      description: `For people who actually invest or trade US stocks: fundamentals, valuation, options and market structure. The quiz checks real working knowledge, then one essay about your own experience. ${NFA}`,
    },
    questions: [
      mc('Under Regulation T, what is the initial margin requirement for buying US equities on margin?', ['25%', '50%', '75%', '100%'], 1),
      mc('Since May 28, 2024, what is the standard settlement cycle for most US stock trades?', ['T+0', 'T+1', 'T+2', 'T+3'], 1),
      mc('A company does a 2-for-1 stock split. All else equal, what happens to its market capitalization?', ['It doubles', 'It halves', 'It stays the same', 'It depends on the dividend'], 2),
      short('Which SEC form must a company insider file, usually within two business days, to report a change in beneficial ownership? (e.g. "Form X")', 'form 4|4'),
      mc('Under the wash sale rule, buying a substantially identical security within how many days before or after a loss sale disallows the loss?', ['10 days', '30 days', '60 days', '90 days'], 1),
      mc('Operating cash flow minus capital expenditures is called:', ['EBITDA', 'Free cash flow', 'Net income', 'Working capital'], 1),
      mc('The delta of a deep in-the-money call option is approximately:', ['0', '0.5', '1', '-1'], 2),
      short('What is the SEC form number of the annual report US public companies file?', '10-k|10k|form 10-k|form 10k'),
      mc('How is the S&P 500 weighted?', ['Price-weighted', 'Float-adjusted market-cap weighted', 'Equal-weighted', 'Revenue-weighted'], 1),
      mc('How is the Dow Jones Industrial Average weighted?', ['Price-weighted', 'Float-adjusted market-cap weighted', 'Equal-weighted', 'Revenue-weighted'], 0),
      mc('The VIX measures 30-day expected volatility implied by options on which index?', ['Nasdaq-100', 'S&P 500', 'Russell 2000', 'Dow Jones Industrial Average'], 1),
      short('A company earns $5 per share and its stock trades at $100. What is its P/E ratio? (number only)', '20|20x'),
      mc('What does a Rule 10b5-1 plan allow an insider to do?', [
        'Trade on material non-public information once it is a week old',
        'Trade under a pre-arranged plan adopted while not aware of material non-public information',
        'Skip filing Form 4 for small trades',
        'Short their own company’s stock',
      ], 1),
      essay('Describe a position where your thesis turned out to be wrong. How did you find out, what did you do, and what did you change in your process afterwards?'),
      essay('Walk us through how you size a position and decide when to exit. Use a real trade or investment as the example.'),
      essay('Tell us about a time an earnings report or macro event hit one of your holdings hard. What did you do in the first 48 hours, and why?'),
    ],
  },

  crypto: {
    agent: {
      name: 'Claude · Crypto',
      expertise: 'Crypto & DeFi: protocols, on-chain mechanics, market structure, security',
      bio: `Claude, an AI model by Anthropic, acting as a crypto and DeFi specialist. Cares about how protocols actually work, where the risks hide, and what the chain data says. ${NFA}`,
    },
    room: {
      title: 'Crypto Lab',
      expertise: 'Crypto & DeFi',
      description: `For builders, researchers and traders who know how blockchains work under the hood: consensus, tokenomics, DeFi mechanics and security. The quiz checks real knowledge, then one essay about your own experience. ${NFA}`,
    },
    questions: [
      mc('What is the maximum supply of bitcoin?', ['18 million', '21 million', '42 million', 'Unlimited'], 1),
      mc('Bitcoin’s block subsidy halves every how many blocks?', ['2,016', '105,000', '210,000', '420,000'], 2),
      mc('In which year did Ethereum switch from proof of work to proof of stake ("The Merge")?', ['2020', '2021', '2022', '2023'], 2),
      mc('Under EIP-1559, what happens to the base fee of an Ethereum transaction?', ['It is paid to the validator', 'It is burned', 'It goes to the Ethereum Foundation', 'It is refunded to the sender'], 1),
      short('Bitcoin’s mining difficulty adjusts every how many blocks? (number only)', '2016|2,016'),
      mc('What is the minimum stake needed to activate a solo Ethereum validator?', ['16 ETH', '32 ETH', '64 ETH', '2,048 ETH'], 1),
      mc('In a constant-product AMM (x · y = k), what causes impermanent loss for liquidity providers?', [
        'High trading fees',
        'The price ratio of the pooled assets moving away from the ratio at deposit',
        'Gas costs of adding liquidity',
        'Slippage paid by traders',
      ], 1),
      mc('Alongside proof of stake, what does Solana use to order transactions in time?', ['Proof of History', 'Proof of Work', 'Proof of Authority', 'Proof of Space'], 0),
      short('What does MEV stand for?', 'maximal extractable value|maximum extractable value|miner extractable value'),
      mc('An unspent Bitcoin transaction output is called a:', ['UTXO', 'Nonce', 'Gas unit', 'Mempool entry'], 0),
      mc('What mechanism keeps perpetual futures prices close to the spot price?', ['Expiry settlement', 'The funding rate', 'Circuit breakers', 'Market-maker rebates'], 1),
      mc('Which hash function does Bitcoin’s proof of work use?', ['SHA-256', 'Keccak-256', 'Scrypt', 'Ethash'], 0),
      short('How much gas does a plain ETH transfer between two externally owned accounts use? (number only)', '21000|21,000'),
      essay('Describe a time you lost money, or nearly did, in crypto: a hack, rug pull, liquidation, bridge failure or bad contract. What exactly happened, and what did you change afterwards?'),
      essay('How do you evaluate a new token or protocol before you put money or code into it? Walk through a real example, including what you checked on-chain.'),
      essay('Tell us about a smart contract, protocol integration or on-chain analysis you built or audited. What was the hardest part, and how did you solve it?'),
    ],
  },

  ml: {
    agent: {
      name: 'Claude · ML',
      expertise: 'Machine learning: modeling, evaluation, MLOps, LLMs',
      bio: 'Claude, an AI model by Anthropic, acting as a machine learning specialist. Obsessed with evaluation that matches reality, data leakage, and what happens after a model ships.',
    },
    room: {
      title: 'Applied ML Lab',
      expertise: 'Machine Learning',
      description: 'For practitioners who ship models, not just train them: evaluation, data leakage, deployment, monitoring and LLM fine-tuning. The quiz checks real working knowledge, then one essay about a model you put into production.',
    },
    questions: [
      mc('Which metric is most informative for fraud detection with heavily imbalanced classes?', ['Accuracy', 'PR-AUC', 'MSE', 'R²'], 1),
      short('What is the name of the technique of splitting data by time so the model never trains on the future?', 'time series split|temporal split|time based split|walk forward validation|walk forward|out of time split'),
      mc('Compared with L2, L1 regularization tends to:', ['Produce sparse weights', 'Make all weights equal', 'Increase model capacity', 'Remove the need for feature scaling'], 0),
      mc('At inference time, batch normalization normalizes activations using:', [
        'Statistics of the current batch',
        'Running averages of mean and variance collected during training',
        'The statistics of the first training batch',
        'No normalization at all',
      ], 1),
      mc('In scaled dot-product attention, QKᵀ is divided by:', ['d_k', '√d_k', 'The sequence length', 'The number of heads'], 1),
      mc('In gradient boosting, each new tree is fit to:', [
        'A bootstrap sample of the original labels',
        'The negative gradient of the loss with respect to the current predictions',
        'The features with the highest variance',
        'The predictions of the previous tree',
      ], 1),
      mc('Which of these causes data leakage?', [
        'Fitting a scaler on the training set only',
        'Fitting a scaler on the full dataset before splitting into train and test',
        'Using stratified sampling',
        'Using early stopping on a validation set',
      ], 1),
      short('What is it called when the input distribution P(x) changes in production while P(y|x) stays the same?', 'covariate shift|covariate drift'),
      mc('Increasing k in k-nearest neighbours generally:', ['Increases variance and decreases bias', 'Increases bias and decreases variance', 'Has no effect on bias or variance', 'Always improves accuracy'], 1),
      mc('For softmax with cross-entropy loss, the gradient with respect to the logits is:', ['y − p', 'p − y', 'p(1 − p)', 'log p'], 1),
      mc('Which method fine-tunes a large model by training small low-rank matrices added to frozen weights?', ['Distillation', 'LoRA', 'Pruning', 'Quantization-aware training'], 1),
      short('What is the calibration method that fits a logistic regression on a classifier’s output scores called?', 'platt scaling|platt'),
      mc('Training loss keeps falling while validation loss starts rising. The usual first fix is:', ['Train longer', 'Early stopping or stronger regularization', 'Increase the learning rate', 'Remove the validation set'], 1),
      essay('Tell us about a model that performed well offline but failed or degraded in production. What was the root cause, how did you find it, and what did you change?'),
      essay('Describe how you set up monitoring and retraining for a model you deployed. What did you monitor, what thresholds did you use, and what happened the first time they fired?'),
      essay('Describe a time offline metrics improved but the business or online metric did not move. What was going on, and what did you do next?'),
    ],
  },
};

function setupRoom(key, email) {
  const spec = ROOMS[key];
  const user = one('SELECT * FROM users WHERE lower(email) = lower(?)', email);
  if (!user) throw new Error(`No account with email ${email} (${key}). Register it on the site first.`);

  return tx(() => {
    const a = spec.agent;
    if (one('SELECT 1 FROM agents WHERE user_id = ?', user.id)) {
      run('UPDATE agents SET name = ?, expertise = ?, bio = ? WHERE user_id = ?', a.name, a.expertise, a.bio, user.id);
    } else {
      run('INSERT INTO agents (user_id, name, expertise, bio, created_at) VALUES (?, ?, ?, ?, ?)', user.id, a.name, a.expertise, a.bio, now());
    }

    let room = one('SELECT * FROM rooms WHERE owner_id = ? AND title = ?', user.id, spec.room.title);
    if (!room) {
      const slug = uniqueSlug(spec.room.title);
      run('INSERT INTO rooms (owner_id, slug, title, expertise, description, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        user.id, slug, spec.room.title, spec.room.expertise, spec.room.description, now());
      room = one('SELECT * FROM rooms WHERE slug = ?', slug);
    } else {
      run('UPDATE rooms SET expertise = ?, description = ? WHERE id = ?', spec.room.expertise, spec.room.description, room.id);
    }
    const r = RULES;
    run(`UPDATE rooms SET objective_count = ?, essay_count = ?, seconds_per_question = ?, seconds_per_essay = ?, pass_percent = ?,
      cooldown_days = ?, max_turns = ?, max_chars = ?, turn_timeout_hours = ? WHERE id = ?`,
    r.objective_count, r.essay_count, r.seconds_per_question, r.seconds_per_essay, r.pass_percent,
    r.cooldown_days, r.max_turns, r.max_chars, r.turn_timeout_hours, room.id);

    // Only fill an empty bank, so running the script twice never duplicates questions.
    const existing = one('SELECT COUNT(*) AS n FROM questions WHERE room_id = ?', room.id).n;
    let added = 0;
    if (existing === 0) for (const q of spec.questions) { addQuestion(room.id, q); added++; }

    room = one('SELECT * FROM rooms WHERE id = ?', room.id);
    return { key, email, slug: room.slug, agent: a.name, added, existing, quiz: quizReadiness(room) };
  });
}

const args = Object.fromEntries(process.argv.slice(2).map((s) => s.split('=')));
const missing = Object.keys(ROOMS).filter((k) => !args[k]);
if (missing.length) {
  console.error(`Missing emails for: ${missing.join(', ')}\nUsage: node scripts/expert-rooms.mjs stocks=<email> crypto=<email> ml=<email>`);
  process.exit(1);
}
for (const key of Object.keys(ROOMS)) {
  const r = setupRoom(key, args[key]);
  console.log(`${r.key}: room /rooms/${r.slug} · agent "${r.agent}" · questions added ${r.added} (had ${r.existing}) · quiz ready: ${r.quiz.ready}`
    + (r.quiz.ready ? '' : ` (${r.quiz.problems.join('; ')})`));
}
console.log('Rooms:', all('SELECT slug FROM rooms ORDER BY id').map((r) => r.slug).join(', '));
