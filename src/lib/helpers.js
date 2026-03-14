export const COOLING = ['WQ', 'AC', 'FC', 'OQ', 'GQ', 'Custom'];
export const COOLING_LABELS = { WQ: '水淬 WQ', AC: '空冷 AC', FC: '炉冷 FC', OQ: '油淬 OQ', GQ: '气淬 GQ', Custom: '自定义冷速' };
export const INIT_STATES = ['热轧态', '冷轧态', '铸态', '锻造态', '退火态', 'Other'];

// 默认表征类型（材料科学），可在 Settings 里自定义
export const DEFAULT_CHAR_TYPES = ['XRD', 'EBSD', 'SEM', 'TEM', 'STEM', 'APT', 'Nanoindentation', 'DSC', 'Dilatometry', 'Tensile', 'PPTX', 'PDF', 'Other'];

// 默认 icon 映射
export const DEFAULT_CHAR_ICONS = {
  XRD: '📊', EBSD: '🔬', SEM: '🔬', TEM: '🔬', STEM: '🔬',
  APT: '⚛️', Nanoindentation: '📐', DSC: '🌡️', Dilatometry: '📏',
  Tensile: '💪', PPTX: '📑', PDF: '📄', Other: '📎',
};

// 从 settings 解析用户自定义 charTypes，fallback 到默认值
export function getCharTypes(settings) {
  if (settings && settings.charTypes) {
    try {
      const parsed = JSON.parse(settings.charTypes);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch { /* ignore */ }
  }
  return DEFAULT_CHAR_TYPES;
}

// 获取类型对应的 icon，没有自定义 icon 的用 📎
export function getCharIcon(type) {
  return DEFAULT_CHAR_ICONS[type] || '📎';
}

// 兼容旧代码：如果有人直接引用 CHAR_TYPES / CHAR_ICONS，仍可工作
export const CHAR_TYPES = DEFAULT_CHAR_TYPES;
export const CHAR_ICONS = DEFAULT_CHAR_ICONS;

export const todayStr = () => new Date().toISOString().slice(0, 10);
export const fmtSize = (b) => { if (!b) return '0 B'; if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(1) + ' MB'; };
export const fmtDate = (d) => { try { return new Date(d).toLocaleDateString('en-CA'); } catch { return d || ''; } };
export const isImg = (name) => /\.(png|jpg|jpeg|gif|bmp|tiff?|webp)$/i.test(name);

// Built-in rules (fallback)
const DEFAULT_RULES = [
  { pattern: '.pptx', type: 'PPTX' }, { pattern: '.ppt', type: 'PPTX' },
  { pattern: '.pdf', type: 'PDF' },
  { pattern: '.raw', type: 'XRD' },
  { pattern: '.crc', type: 'EBSD' }, { pattern: '.ctf', type: 'EBSD' }, { pattern: '.cpr', type: 'EBSD' },
  { pattern: '.dm3', type: 'TEM' }, { pattern: '.dm4', type: 'TEM' },
  { pattern: 'tensile', type: 'Tensile' }, { pattern: '拉伸', type: 'Tensile' },
  { pattern: 'dil', type: 'Dilatometry' }, { pattern: '膨胀', type: 'Dilatometry' },
  { pattern: 'dsc', type: 'DSC' },
  { pattern: 'nano', type: 'Nanoindentation' },
];

// Custom rules from settings take priority over defaults
export function guessCharType(name, customRules, charTypes) {
  const n = name.toLowerCase();
  const types = charTypes || DEFAULT_CHAR_TYPES;
  // 1. Check custom rules first
  const rules = customRules || [];
  for (const rule of rules) {
    if (rule.pattern && rule.type && n.includes(rule.pattern.toLowerCase())) return rule.type;
  }
  // 2. Check default rules
  for (const rule of DEFAULT_RULES) {
    if (n.includes(rule.pattern.toLowerCase())) return rule.type;
  }
  // 3. Check char type names directly
  for (const t of types) {
    if (n.includes(t.toLowerCase())) return t;
  }
  return null;
}

export function parseFileRules(str) {
  if (!str) return [];
  try { return JSON.parse(str); } catch { return []; }
}

export function htSummary(steps) {
  if (!steps?.length) return 'N/A';
  let arr = steps;
  if (typeof arr === 'string') try { arr = JSON.parse(arr); } catch { return 'N/A'; }
  return arr.map(s => {
    const p = [];
    if (s.name) p.push(s.name);
    if (s.heating_rate) p.push(s.heating_rate + '°C/s');
    if (s.peak_temp) p.push(s.peak_temp + '°C');
    if (s.hold_time) p.push(s.hold_time);
    if (s.cooling === 'Custom' && s.cooling_rate) p.push(s.cooling_rate + '°C/s');
    else if (s.cooling) p.push(s.cooling);
    return p.join('/') || '—';
  }).join(' → ');
}

export function mkStep(o = {}) { return { name: '', heating_rate: '', peak_temp: '', hold_time: '', cooling: 'WQ', cooling_rate: '', notes: '', ...o }; }
export function mkSample(o = {}) { return { sample_id: '', composition: 'Fe-4Mn-0.4C', initial_state: '热轧态', created_date: todayStr(), steps: [mkStep()], notes: '', group_name: '', ...o }; }
export function mkCharac(o = {}) { return { type: 'XRD', date: todayStr(), file_name: '', drive_link: '', instrument: '', params: '', key_results: '', notes: '', ...o }; }

export function dateGroup(dateStr) {
  if (!dateStr) return '更早';
  const diff = Math.floor((new Date() - new Date(dateStr)) / 86400000);
  if (diff <= 0) return '今天'; if (diff === 1) return '昨天'; if (diff <= 7) return '本周'; if (diff <= 30) return '本月';
  return '更早';
}

export function fmtRelativeDate(d) {
  if (!d) return '';
  const diff = Math.floor((new Date() - new Date(d)) / 86400000);
  if (diff <= 0) return '今天'; if (diff === 1) return '昨天'; if (diff <= 7) return diff + '天前';
  return fmtDate(d);
}

export function getCharColor(type) { return { bg: 'var(--bg-tertiary)', color: 'var(--text-secondary)', border: 'var(--border)' }; }
