/* Bizom Field Pulse — Official Google @google/genai SDK Service (Local Server Proxy)
 * Reads GEMINI_API_KEY strictly from environment or git-ignored .env files (never browser-exposed).
 * Resolves @google/genai from local workspace node_modules OR %LOCALAPPDATA%\BizomFieldPulsePlaywright.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.7-flash'
]);
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

function resolveGenAI() {
  const candidates = [
    '@google/genai',
    path.join(__dirname, 'node_modules', '@google', 'genai'),
    path.join(ROOT_DIR, 'node_modules', '@google', 'genai'),
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'BizomFieldPulsePlaywright', 'node_modules', '@google', 'genai')
      : ''
  ].filter(Boolean);

  for (const modPath of candidates) {
    try {
      const mod = require(modPath);
      if (mod && typeof mod.GoogleGenAI === 'function') return mod;
    } catch (_) {
      // try next path
    }
  }
  return null;
}

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function readGeminiConfig() {
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
    const model = ALLOWED_MODELS.has(process.env.GEMINI_MODEL) ? process.env.GEMINI_MODEL : DEFAULT_MODEL;
    return {
      apiKey: (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim(),
      model,
      source: 'env'
    };
  }
  const envFiles = [
    path.join(ROOT_DIR, '.env'),
    path.join(ROOT_DIR, '.env.local'),
    path.join(__dirname, '.env')
  ];
  for (const f of envFiles) {
    const parsed = parseEnvFile(f);
    const keyVal = (parsed.GEMINI_API_KEY || parsed.GOOGLE_API_KEY || '').trim();
    if (keyVal) {
      const model = ALLOWED_MODELS.has(parsed.GEMINI_MODEL) ? parsed.GEMINI_MODEL : DEFAULT_MODEL;
      return {
        apiKey: keyVal,
        model,
        source: path.relative(ROOT_DIR, f).replace(/\\/g, '/')
      };
    }
  }
  return { apiKey: '', model: DEFAULT_MODEL, source: 'none' };
}

function saveLocalEnvKey(apiKey, model) {
  const cleanKey = String(apiKey || '').trim().replace(/[\r\n]/g, '');
  if (!cleanKey || cleanKey.length < 15) {
    throw new Error('Please provide a valid Gemini API key.');
  }
  const chosenModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  const envPath = path.join(ROOT_DIR, '.env');
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
  const filtered = existing.filter(l => !/^\s*(GEMINI_API_KEY|GEMINI_MODEL)\s*=/.test(l) && l.trim() !== '');
  filtered.push(`GEMINI_API_KEY=${cleanKey}`);
  filtered.push(`GEMINI_MODEL=${chosenModel}`);
  fs.writeFileSync(envPath, filtered.join('\n') + '\n', 'utf8');
  return { ok: true, model: chosenModel, source: '.env' };
}

function buildSystemInstruction(taskType) {
  const baseRules = [
    'You are the Bizom Field Pulse AI Operations Analyst embedded in an enterprise Secondary GT & Tertiary GT Sales Compliance Dashboard in India.',
    'Operating Rules Reference:',
    '- 100-pt Daily Scorecard: Attendance by 10:35 AM (25 pts), First Call by 11:30 AM (25 pts), Productive Call >= 1 (25 pts), Valid Stock Audit >= 3 non-tester SKUs on visited existing outlets (10 pts; New <=30d exempt), EOD Report (10 pts), Consistency Bonus (5 pts).',
    '- GPS Proximity: Gold <= 50m, Silver <= 100m (Confirmed Physical Visit, target 6/day), Copper <= 200m (Review), >200m (Telephonic / Outside Range).',
    '- Rejected orders are excluded from OrderReport amounts and Order Book Dec 26 totals.',
    '- Strictly rely ONLY on the JSON metrics & sample rows provided in dashboardContext. Never fabricate employee names, outlets, rupee totals, or counts not shown in context. Format currency in INR (₹).'
  ];

  if (taskType === 'executive_brief') {
    baseRules.push(
      'TASK: Write a crisp, ready-to-share ZSM & Leadership Daily Summary.',
      'Include: 1) Headline Metrics & Target Pace, 2) Zone Standings (East/West/South/North), 3) Top Performing Reps, 4) Coaching & Escalation Watchlist (Late attendance/1st call, 0 PC, missing Stock Audits or EOD), 5) Actionable Next Steps for today.',
      'Use clean bullet points and compact WhatsApp-friendly formatting.'
    );
  } else if (taskType === 'anomaly_audit') {
    baseRules.push(
      'TASK: Diagnose Compliance Exceptions, Stock Audit Failures, GPS/Telephonic Flags & Leakage.',
      'Highlight concrete patterns (e.g., invalid Stock Audits like 0/1 or Gift-Set-First, excessive telephonic calls >100m, late first calls past 11:30 AM, high collection recovery gaps, or Order Book target lag) using exact names & numbers from context.'
    );
  } else if (taskType === 'roster_match') {
    baseRules.push(
      'TASK: Analyze Unregistered Parity Personnel and Employee/Outlet Matching.',
      'Compare unregistered report personnel against known Master Roster employees & ZSMs, flag likely duplicates/aliases (spelling variations), classify Secondary GT vs Tertiary EFE Promoter, and recommend whether to Onboard or Alias Map.'
    );
  } else if (taskType === 'lms_correlation') {
    baseRules.push(
      'TASK: Analyze EZE LMS Course 1 (Everything EZE) training progress & account approvals vs Bizom field compliance.',
      'Highlight Course 1 completion rate, zero-progress enrolled reps needing follow-up, pending/unconfigured approvals, and whether Course 1 completers achieve higher Good/Excellent field compliance.'
    );
  } else {
    baseRules.push(
      'TASK: Answer the user question accurately, concisely, and directly from the filtered dashboard data provided. Use clean markdown headings/bullets/tables when helpful.'
    );
  }
  return baseRules.join('\n');
}

async function generateGeminiReply(payload = {}) {
  const sdk = resolveGenAI();
  if (!sdk) {
    throw new Error('Google @google/genai SDK is not installed locally. Run npm install @google/genai in %LOCALAPPDATA%\\BizomFieldPulsePlaywright.');
  }
  const cfg = readGeminiConfig();
  if (!cfg.apiKey) {
    throw new Error('GEMINI_API_KEY is not configured yet. Click "Configure API Key" to save it into local git-ignored .env.');
  }

  const taskType = String(payload.taskType || 'chat');
  const chosenModel = ALLOWED_MODELS.has(payload.model) ? payload.model : cfg.model;
  const prompt = String(payload.prompt || '').trim();
  if (!prompt) throw new Error('Prompt is empty.');

  const contextJson = payload.dashboardContext
    ? JSON.stringify(payload.dashboardContext).slice(0, 60000)
    : '{}';

  const history = Array.isArray(payload.history) ? payload.history.slice(-8) : [];
  const contents = [];
  for (const turn of history) {
    if (!turn || !turn.text) continue;
    contents.push({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(turn.text).slice(0, 8000) }]
    });
  }
  contents.push({
    role: 'user',
    parts: [
      {
        text: `LIVE FILTERED DASHBOARD CONTEXT (JSON):\n${contextJson}\n\nUSER REQUEST:\n${prompt}`
      }
    ]
  });

  const ai = new sdk.GoogleGenAI({ apiKey: cfg.apiKey });
  const tryModels = [chosenModel, 'gemini-3.5-flash-lite', 'gemini-3.5-flash']
    .filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  let response = null;
  let usedModel = chosenModel;
  let lastErr = null;
  for (const candidateModel of tryModels) {
    try {
      response = await ai.models.generateContent({
        model: candidateModel,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(taskType),
          temperature: taskType === 'roster_match' ? 0.15 : 0.35,
          maxOutputTokens: 2048
        }
      });
      usedModel = candidateModel;
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      if (!/(404|NOT_FOUND|503|UNAVAILABLE|no longer available)/i.test(msg)) {
        throw err;
      }
    }
  }
  if (lastErr) throw lastErr;

  const text = (response && typeof response.text === 'string' && response.text.trim())
    ? response.text.trim()
    : 'Gemini returned an empty response.';

  return {
    ok: true,
    text,
    model: usedModel,
    usage: response?.usageMetadata || null
  };
}

function getStatus() {
  const sdk = resolveGenAI();
  const cfg = readGeminiConfig();
  return {
    ok: true,
    sdkReady: Boolean(sdk),
    configured: Boolean(cfg.apiKey),
    model: cfg.model,
    source: cfg.source,
    allowedModels: [...ALLOWED_MODELS]
  };
}

module.exports = {
  resolveGenAI,
  readGeminiConfig,
  saveLocalEnvKey,
  generateGeminiReply,
  getStatus,
  ALLOWED_MODELS,
  DEFAULT_MODEL
};

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--status')) {
    process.stdout.write(JSON.stringify(getStatus()));
    process.exit(0);
  }

  let stdinData = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { stdinData += chunk; });
  process.stdin.on('end', async () => {
    try {
      const payload = stdinData.trim() ? JSON.parse(stdinData) : {};
      if (args.includes('--save-key')) {
        const res = saveLocalEnvKey(payload.apiKey, payload.model);
        process.stdout.write(JSON.stringify(res));
      } else {
        const res = await generateGeminiReply(payload);
        process.stdout.write(JSON.stringify(res));
      }
    } catch (err) {
      process.stdout.write(JSON.stringify({ ok: false, error: err?.message || String(err) }));
      process.exitCode = 1;
    }
  });
}
