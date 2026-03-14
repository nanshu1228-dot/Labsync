import { useState, useEffect } from 'react';
import * as db from '../lib/db';
import { DEFAULT_CHAR_TYPES, getCharTypes, parseFileRules } from '../lib/helpers';

export default function Settings({ settings, setSettings, templates, setTemplates, user, charTypes, features }) {
  const [newPattern, setNewPattern] = useState('');
  const [newType, setNewType] = useState(charTypes[0] || 'XRD');
  const [newKnowledge, setNewKnowledge] = useState('');
  const [syncStatus, setSyncStatus] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [newCharType, setNewCharType] = useState('');

  const updateSetting = async (key, value) => {
    setSettings(p => ({ ...p, [key]: value }));
    try { await db.saveSetting(key, value); } catch (e) { console.error(e); }
  };

  const fileRules = parseFileRules(settings.fileRules);
  const addRule = async () => {
    if (!newPattern.trim()) return;
    const rules = [...fileRules, { pattern: newPattern.trim().toLowerCase(), type: newType }];
    await updateSetting('fileRules', JSON.stringify(rules));
    setNewPattern('');
  };
  const removeRule = async (index) => {
    await updateSetting('fileRules', JSON.stringify(fileRules.filter((_, i) => i !== index)));
  };

  const knowledge = (() => { try { return JSON.parse(settings.aiKnowledge || '[]'); } catch { return []; } })();
  const addKnowledge = async () => {
    if (!newKnowledge.trim()) return;
    await updateSetting('aiKnowledge', JSON.stringify([...knowledge, newKnowledge.trim()]));
    setNewKnowledge('');
  };
  const removeKnowledge = async (index) => {
    await updateSetting('aiKnowledge', JSON.stringify(knowledge.filter((_, i) => i !== index)));
  };

  // ── Char Types Management ──
  const addCharType = async () => {
    if (!newCharType.trim()) return;
    const name = newCharType.trim();
    if (charTypes.includes(name)) { setNewCharType(''); return; }
    const updated = [...charTypes, name];
    await updateSetting('charTypes', JSON.stringify(updated));
    setNewCharType('');
  };
  const removeCharType = async (index) => {
    const updated = charTypes.filter((_, i) => i !== index);
    await updateSetting('charTypes', JSON.stringify(updated));
  };
  const resetCharTypes = async () => {
    await updateSetting('charTypes', JSON.stringify(DEFAULT_CHAR_TYPES));
  };

  // Sync status
  useEffect(() => { db.getSyncStatus().then(setSyncStatus).catch(() => {}); }, []);
  const doSync = async () => {
    setSyncing(true);
    try {
      const result = await db.triggerSync();
      alert(result.ok ? `同步完成: 新增 ${result.newFiles}, 失效 ${result.brokenLinks}, 缺链接 ${result.missingLinks}` : `同步失败: ${result.error}`);
      db.getSyncStatus().then(setSyncStatus).catch(() => {});
    } catch (e) { alert('同步失败: ' + e.message); }
    setSyncing(false);
  };

  const doExport = async () => {
    try {
      const data = await db.exportAll();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a');
      a.href = url; a.download = `steellab-backup-${new Date().toISOString().slice(0,10)}.json`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { alert('Export failed: ' + e.message); }
  };

  const doImport = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try { await db.importAll(JSON.parse(ev.target.result)); alert('Import 成功！'); window.location.reload(); }
      catch { alert('文件格式不正确或权限不足'); }
    };
    reader.readAsText(file);
  };

  const driveConfigured = features?.driveSync;
  const aiConfigured = !!(settings.aiEndpoint && settings.aiKey);

  return (
    <div style={{ height: '100%', overflow: 'auto', padding: '36px 48px' }}>
      <div style={{ maxWidth: 640, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 32 }}>
          <h1 style={{ fontSize: 'var(--font-size-xl)', fontWeight: 700, letterSpacing: '-0.02em' }}>Settings</h1>
          {user && <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--success)', background: 'var(--success-light)', padding: '3px 10px', borderRadius: 'var(--radius-sm)' }}>✓ {user.email || '单用户模式'}</span>}
        </div>

        {/* Feature Status */}
        <div className="card" style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>⚙️ 功能状态</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {[
              { label: 'Google Drive 同步', ok: driveConfigured, hint: '在 Cloudflare 设置 GD_SERVICE_KEY + GD_ROOT_FOLDER_ID' },
              { label: 'R2 文件缓冲', ok: features?.r2Upload, hint: '创建 R2 bucket 并在 wrangler.toml 中绑定' },
              { label: '邮件通知', ok: features?.emailNotify, hint: '在 Cloudflare 设置 RESEND_API_KEY + NOTIFY_EMAIL' },
              { label: 'AI 归档', ok: aiConfigured, hint: '在下方配置 AI API Endpoint 和 Key' },
              { label: 'Cloudflare Access', ok: !!user?.email, hint: '配置后可限制访问并追踪用户身份' },
            ].map(({ label, ok, hint }) => (
              <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                <span style={{ color: ok ? 'var(--success)' : 'var(--text-faint)', fontSize: 14 }}>{ok ? '✓' : '○'}</span>
                <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 500, flex: 1 }}>{label}</span>
                {!ok && <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-faint)' }}>{hint}</span>}
              </div>
            ))}
          </div>
        </div>

        {/* Char Types Management */}
        <div className="card" style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>🏷️ 表征类型管理</div>
          <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.6 }}>
            自定义你的领域的表征手段。修改后全局生效（Inbox、Library、文件规则等）。
          </div>
          <div style={{ marginBottom: 14, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {charTypes.map((t, i) => (
              <div key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', fontSize: 'var(--font-size-sm)' }}>
                <span>{t}</span>
                <button className="btn-icon" style={{ fontSize: 10, width: 18, height: 18, color: 'var(--text-faint)' }} onClick={() => removeCharType(i)}>✕</button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 items-center">
            <input style={{ flex: 1, fontSize: 'var(--font-size-sm)' }} placeholder="新类型名称，如 Raman, AFM, XPS..." value={newCharType} onChange={e => setNewCharType(e.target.value)} onKeyDown={e => e.key === 'Enter' && addCharType()} />
            <button className="btn btn-sm" onClick={addCharType}>+ 添加</button>
            <button className="btn btn-ghost btn-sm" onClick={resetCharTypes} title="恢复默认（材料科学）">重置</button>
          </div>
        </div>

        {/* AI Model */}
        <div className="card" style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>🤖 AI Model</div>
          <div className="field" style={{ marginBottom: 16 }}>
            <label className="field-label">API Endpoint</label>
            <input placeholder="https://api.deepseek.com/v1/chat/completions" value={settings.aiEndpoint||''} onChange={e => updateSetting('aiEndpoint', e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 16 }}>
            <label className="field-label">API Key</label>
            <input type="password" placeholder="sk-..." value={settings.aiKey||''} onChange={e => updateSetting('aiKey', e.target.value)} />
          </div>
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <div className="field"><label className="field-label">快速模式 Model</label>
              <input placeholder="deepseek-chat" value={settings.aiModel||''} onChange={e => updateSetting('aiModel', e.target.value)} /></div>
            <div className="field"><label className="field-label">深度思考 Model</label>
              <input placeholder="deepseek-reasoner" value={settings.aiDeepModel||''} onChange={e => updateSetting('aiDeepModel', e.target.value)} /></div>
          </div>
          <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', lineHeight: 1.7 }}>快速模式用于日常归档，深度模式用于分析总结。兼容 OpenAI 格式（DeepSeek / OpenAI / 其他）。</div>
        </div>

        {/* File Rules */}
        <div className="card" style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>📂 文件识别规则</div>
          <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.6 }}>自定义规则优先于内置规则和 AI 分析。</div>
          {fileRules.length > 0 && <div style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {fileRules.map((rule, i) => (
              <div key={i} className="flex items-center gap-2" style={{ padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                <code style={{ flex: 1, fontSize: 'var(--font-size-sm)', fontFamily: 'var(--font-mono)' }}>{rule.pattern}</code>
                <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)' }}>→</span>
                <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600 }}>{rule.type}</span>
                <button className="btn-icon" style={{ fontSize: 12, width: 24, height: 24, color: 'var(--text-faint)' }} onClick={() => removeRule(i)}>✕</button>
              </div>
            ))}
          </div>}
          <div className="flex gap-2 items-center">
            <input style={{ flex: 1, fontSize: 'var(--font-size-sm)' }} placeholder="关键词，如 .crc, dil, 拉伸..." value={newPattern} onChange={e => setNewPattern(e.target.value)} onKeyDown={e => e.key === 'Enter' && addRule()} />
            <select style={{ width: 'auto', fontSize: 'var(--font-size-sm)', padding: '6px 10px' }} value={newType} onChange={e => setNewType(e.target.value)}>{charTypes.map(t => <option key={t}>{t}</option>)}</select>
            <button className="btn btn-sm" onClick={addRule}>+ 添加</button>
          </div>
        </div>

        {/* AI Knowledge */}
        <div className="card" style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>🧠 AI 知识库</div>
          <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.6 }}>归档成功后自动提炼规则，也可手动添加。每次 AI 请求带上（约 200 token）。</div>
          {knowledge.length > 0 && <div style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {knowledge.map((rule, i) => (
              <div key={i} className="flex items-center gap-2" style={{ padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                <span style={{ flex: 1, fontSize: 'var(--font-size-sm)' }}>{rule}</span>
                <button className="btn-icon" style={{ fontSize: 12, width: 24, height: 24, color: 'var(--text-faint)' }} onClick={() => removeKnowledge(i)}>✕</button>
              </div>
            ))}
          </div>}
          <div className="flex gap-2">
            <input style={{ flex: 1, fontSize: 'var(--font-size-sm)' }} placeholder="如：文件名带温度数字对应样品编号..." value={newKnowledge} onChange={e => setNewKnowledge(e.target.value)} onKeyDown={e => e.key === 'Enter' && addKnowledge()} />
            <button className="btn btn-sm" onClick={addKnowledge}>+ 添加</button>
          </div>
        </div>

        {/* Google Drive Sync */}
        <div className="card" style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>📁 Google Drive</div>
          {driveConfigured ? (<>
            <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.6 }}>
              归档文件先存到服务器，每天 06:00 / 18:00 自动上传到 Drive 并对比数据库。
              <br />Service Account 免登录，永不过期。
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <button className="btn btn-primary" onClick={doSync} disabled={syncing}>{syncing ? '⏳ 同步中...' : '立即同步'}</button>
            </div>
            {syncStatus.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 4 }}>最近同步记录</div>
                {syncStatus.map(log => (
                  <div key={log.id} style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', fontSize: 'var(--font-size-xs)', display: 'flex', gap: 10, alignItems: 'center' }}>
                    <span style={{ color: log.status === 'done' ? 'var(--success)' : log.status === 'error' ? 'var(--danger)' : 'var(--warning)' }}>
                      {log.status === 'done' ? '✓' : log.status === 'error' ? '✕' : '⏳'}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>{log.started_at}</span>
                    <span style={{ color: 'var(--text-muted)' }}>{log.trigger_type}</span>
                    {log.status === 'done' && <span>+{log.new_files} 新增 / ⚠{log.broken_links} 失效 / 📎{log.missing_links} 缺链接</span>}
                    {log.status === 'error' && <span style={{ color: 'var(--danger)' }}>{(log.errors || '').slice(0, 60)}</span>}
                  </div>
                ))}
              </div>
            )}
          </>) : (
            <div style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-muted)', lineHeight: 1.8 }}>
              未配置 Drive 同步。如需启用，请参考 README 设置 <code>GD_SERVICE_KEY</code> 和 <code>GD_ROOT_FOLDER_ID</code>。
            </div>
          )}
        </div>

        {/* Templates */}
        <div className="card" style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>📋 Templates ({templates.length})</div>
          {templates.length === 0 ? <div style={{ color: 'var(--text-muted)' }}>在样品库里 "Save Template" 创建。</div>
            : templates.map(t => (
              <div key={t.id} style={{ display:'flex', justifyContent:'space-between', padding:'14px 0', borderBottom:'1px solid var(--border-light)', alignItems:'center' }}>
                <div><div style={{ fontWeight:600 }}>{t.name}</div><div style={{ fontSize:'var(--font-size-xs)', color:'var(--text-muted)' }}>{t.composition}</div></div>
                <button className="btn btn-danger btn-sm" onClick={async () => { await db.deleteTemplate(t.id); setTemplates(p => p.filter(x => x.id !== t.id)); }}>Delete</button>
              </div>
            ))}
        </div>

        {/* Data */}
        <div className="card">
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600, marginBottom: 18 }}>💾 Data</div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-ghost" onClick={doExport}>Export JSON</button>
            <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>Import<input type="file" accept=".json" onChange={doImport} style={{ display:'none' }}/></label>
          </div>
        </div>
      </div>
    </div>
  );
}
