// Steel Lab AI — conversation-style assign, knowledge base, model switching

async function call(endpoint, key, model, messages, maxTokens = 2000) {
  const r = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: model || 'deepseek-chat', messages, temperature: 0.2, max_tokens: maxTokens }),
  });
  if (!r.ok) throw new Error(`AI API ${r.status}`);
  const d = await r.json();
  return d.choices?.[0]?.message?.content || '';
}

function parseJSON(t) {
  try { return JSON.parse(t.replace(/```json\s*|```/g, '').trim()); } catch { return null; }
}

function getKnowledge(settings) {
  try { return JSON.parse(settings.aiKnowledge || '[]'); } catch { return []; }
}

function knowledgePrompt(settings) {
  const rules = getKnowledge(settings);
  if (!rules.length) return '';
  return '\n\nLearned rules from user:\n' + rules.map(r => `- ${r}`).join('\n');
}

// ── Conversation-style chat for file assignment ──
const CONV_PROMPT = `You are an AI lab assistant helping manage experiment data files. You talk in mixed Chinese-English.

Your job: help the user assign files to samples with the correct characterization type.

IMPORTANT RULES:
1. When the user describes files, propose an assignment plan and ASK FOR CONFIRMATION before executing.
2. Return JSON with one of these actions:

For proposing assignments (ALWAYS confirm first):
{"action":"propose","plan":[{"fileName":"exact name","sampleId":"S-001","charType":"XRD"}],"message":"确认一下：..."}

For confirmed execution (user said 对/好/确认/ok/yes):
{"action":"execute","plan":[{"fileName":"exact name","sampleId":"S-001","charType":"XRD"}]}

For asking clarification:
{"action":"chat","message":"your question here"}

3. File names in [brackets] are references from the user - match them to pending files.
4. Be smart about partial matches - if user says "cpr files" match all .cpr files.
5. Always use the EXACT file names from the pending list.
ONLY valid JSON, no markdown.`;

export async function chatWithAI(msg, ctx, settings, mode = 'quick', history = []) {
  if (!settings.aiEndpoint || !settings.aiKey) return { action: 'chat', message: '请先在 Settings 配置 AI API。' };
  const model = mode === 'deep' ? (settings.aiDeepModel || settings.aiModel || 'deepseek-chat') : (settings.aiModel || 'deepseek-chat');
  const kb = knowledgePrompt(settings);
  const messages = [
    { role: 'system', content: CONV_PROMPT + kb },
    ...history.slice(-10).map(h => ({ role: h.role === 'ai' ? 'assistant' : 'user', content: h.text })),
    { role: 'user', content: `Context:\n${ctx}\n\nUser: ${msg}` },
  ];
  try {
    const t = await call(settings.aiEndpoint, settings.aiKey, model, messages);
    return parseJSON(t) || { action: 'chat', message: t };
  } catch {
    return { action: 'chat', message: 'AI 请求失败。' };
  }
}

// ── Initial file analysis (when files are dropped) ──
const FILE_PROMPT = `You are a lab assistant. Analyze file names and propose assignments.
Return JSON: {"action":"propose","plan":[{"fileName":"...","sampleId":null,"charType":"XRD","confidence":"high|medium|low"}],"message":"analysis summary in mixed CN-EN"}
If unsure about sample assignment, set sampleId to null and explain in message.
ONLY valid JSON, no markdown.`;

export async function analyzeFiles(files, samples, settings) {
  if (!settings.aiEndpoint || !settings.aiKey) return null;
  const kb = knowledgePrompt(settings);
  const sampleCtx = samples.map(s => `${s.sample_id}: ${s.composition} (${s.group_name || 'no group'})`).join('\n');
  const fileCtx = files.map(f => `- ${f.file_name} (${f.file_size})`).join('\n');
  try {
    const t = await call(settings.aiEndpoint, settings.aiKey, settings.aiModel, [
      { role: 'system', content: FILE_PROMPT + kb },
      { role: 'user', content: `Samples:\n${sampleCtx || '(none)'}\n\nFiles:\n${fileCtx}` },
    ]);
    return parseJSON(t);
  } catch (e) { console.error('AI analyze error:', e); return null; }
}

// ── Summary ──
export async function summarizeSample(sample, characs, settings) {
  if (!settings.aiEndpoint || !settings.aiKey) return '请先配置 AI API。';
  const model = settings.aiDeepModel || settings.aiModel || 'deepseek-chat';
  const steps = (sample.steps || []).map(s =>
    [s.name, s.heating_rate && s.heating_rate + '°C/s', s.peak_temp && s.peak_temp + '°C', s.hold_time, s.cooling].filter(Boolean).join('/')
  ).join(' → ');
  const ch = characs.map(c => `${c.type}(${c.date}): ${c.key_results || 'N/A'}`).join('\n');
  try {
    return await call(settings.aiEndpoint, settings.aiKey, model, [
      { role: 'user', content: `Summarize in mixed CN-EN (2-3 sentences):\nSample: ${sample.sample_id}  Comp: ${sample.composition}  State: ${sample.initial_state}\nHT: ${steps || 'N/A'}  Date: ${sample.created_date}\nCharacs:\n${ch || 'None'}` },
    ]);
  } catch { return 'AI 请求失败。'; }
}

// ── Knowledge extraction: learn from successful assigns ──
export function extractRule(fileName, charType) {
  // Extract pattern from filename → charType mapping
  const ext = fileName.match(/\.(\w+)$/)?.[1]?.toLowerCase();
  if (ext) return `.${ext} 文件 → ${charType}`;
  return null;
}

export function addKnowledge(settings, rule) {
  const rules = getKnowledge(settings);
  if (rules.includes(rule)) return rules; // Already known
  if (rules.length >= 50) rules.shift(); // Keep max 50 rules
  rules.push(rule);
  return rules;
}
