import { useState, useRef, useEffect } from 'react';
import { fmtSize, fmtDate, dateGroup, isImg, guessCharType, parseFileRules, getCharIcon, htSummary } from '../lib/helpers';
import { analyzeFiles, chatWithAI, extractRule, addKnowledge } from '../lib/ai';
import { storeFile, getFile, removeFile, getThumbnail, getAllFileIds } from '../lib/filestore';
import * as db from '../lib/db';

export default function Inbox({ inbox, setInbox, samples, setSamples, settings, loadCharacs, refreshStats, reload, charTypes }) {
  const [dragOver, setDragOver] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [chat, setChat] = useState([{ role: 'ai', text: '你好！拖入文件后我会自动分析。你也可以点击文件名引用，直接告诉我归属。' }]);
  const [chatIn, setChatIn] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMode, setAiMode] = useState('quick'); // 'quick' or 'deep'
  const [thumbnails, setThumbnails] = useState({});
  const [imgModal, setImgModal] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [dragId, setDragId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);
  const [uploading, setUploading] = useState(new Set());
  const [highlightId, setHighlightId] = useState(null);
  const [pendingPlan, setPendingPlan] = useState(null); // AI-proposed plan awaiting confirmation
  const fileRef = useRef(null);
  const chatEnd = useRef(null);
  const chatInputRef = useRef(null);
  const [batchSample, setBatchSample] = useState('');
  const [batchType, setBatchType] = useState('');

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: 'smooth' }); }, [chat]);

  // Restore thumbnails from IndexedDB for existing pending files
  useEffect(() => {
    (async () => {
      const storedIds = await getAllFileIds();
      for (const id of storedIds) {
        const thumb = await getThumbnail(id);
        if (thumb) setThumbnails(p => ({ ...p, [id]: thumb }));
      }
    })();
  }, []);

  const customRules = parseFileRules(settings.fileRules);

  // Helper: get sample info for preview
  const getSamplePreview = (sampleId) => {
    if (!sampleId) return null;
    const s = samples.find(x => String(x.id) === String(sampleId));
    if (!s) return null;
    return `${s.composition} · ${htSummary(s.steps)}`;
  };

  // ── Click file name to insert into chat ──
  const insertFileName = (name) => {
    const ref = `[${name}] `;
    setChatIn(prev => prev + ref);
    chatInputRef.current?.focus();
    if (!sideOpen) setSideOpen(true);
  };

  // ── File Drop ──
  const handleFiles = async (fileList) => {
    const files = Array.from(fileList);
    const items = [];
    for (const file of files) {
      const item = { file_name: file.name, file_size: file.size, file_type: file.type || '', last_modified: file.lastModified ? new Date(file.lastModified).toISOString() : new Date().toISOString(), status: 'pending', assigned_char_type: guessCharType(file.name, customRules) || '', user_notes: '' };
      try {
        const saved = await db.createInboxItem(item);
        items.push(saved);
        await storeFile(saved.id, file); // IndexedDB persistence
        if (isImg(file.name)) {
          const reader = new FileReader();
          reader.onload = (e) => setThumbnails(p => ({ ...p, [saved.id]: e.target.result }));
          reader.readAsDataURL(file);
        }
      } catch (e) { console.error(e); }
    }
    await reload();
    setSideOpen(true);
    setChat(p => [...p, { role: 'ai', text: `收到 ${files.length} 个文件，正在分析...` }]);
    setAiLoading(true);
    const result = await analyzeFiles(items.map(f => ({ file_name: f.file_name, file_size: fmtSize(f.file_size) })), samples, settings);
    setAiLoading(false);
    if (result && result.plan) {
      // AI returned a propose action
      for (const item of items) {
        const match = result.plan.find(r => r.fileName === item.file_name);
        if (match) await db.updateInboxItem(item.id, { ai_suggestion: JSON.stringify(match), status: 'processing', assigned_char_type: match.charType || item.assigned_char_type });
      }
      await reload();
      setPendingPlan(result.plan);
      setChat(p => [...p, { role: 'ai', text: result.message || '分析完成，请确认归档方案：' },
        ...result.plan.map(r => ({ role: 'ai', text: `📄 ${r.fileName} → ${r.sampleId || '?'} / ${r.charType || '?'} ${r.confidence ? `(${r.confidence})` : ''}` })),
        { role: 'ai', text: '👆 说"对"确认执行，或告诉我要修改什么。' }
      ]);
    } else if (result && Array.isArray(result)) {
      // Legacy array format
      for (const item of items) {
        const sug = result.find(r => r.fileName === item.file_name);
        if (sug) await db.updateInboxItem(item.id, { ai_suggestion: JSON.stringify(sug), status: 'processing', assigned_char_type: sug.charType || item.assigned_char_type });
      }
      await reload();
      setChat(p => [...p, { role: 'ai', text: '分析完成！请手动确认归档。' }]);
    } else {
      setChat(p => [...p, { role: 'ai', text: settings.aiEndpoint ? 'AI 分析失败，请手动分配或直接告诉我。' : '未配置 AI，请到 Settings 设置。' }]);
      for (const item of items) await db.updateInboxItem(item.id, { status: 'processing' });
      await reload();
    }
  };

  // ── Execute assignment plan (from AI) ──
  const executePlan = async (plan) => {
    let count = 0;
    for (const item of plan) {
      if (!item.sampleId || !item.charType) continue;
      const sample = samples.find(s => s.sample_id === item.sampleId);
      const file = pending.find(f => f.file_name === item.fileName);
      if (!sample || !file) continue;
      const fileName = file.file_name;
      setUploading(p => new Set([...p, file.id]));
      try {
        const rawFile = await getFile(file.id);
        if (rawFile) {
          await db.uploadFile(rawFile, { sample_id: sample.id, char_type: item.charType, file_name: fileName, date: fmtDate(file.last_modified), notes: file.user_notes || '' });
        } else {
          await db.createCharac(sample.id, { type: item.charType, file_name: fileName, date: fmtDate(file.last_modified), notes: file.user_notes || '' });
        }
      } catch(e) { console.error(e); }
      setUploading(p => { const n = new Set(p); n.delete(file.id); return n; });
      await db.updateInboxItem(file.id, { status: 'assigned', assigned_sample_id: sample.id, assigned_char_type: item.charType });
      await removeFile(file.id);
      // Learn from successful assign
      const rule = extractRule(fileName, item.charType);
      if (rule) {
        const newKb = addKnowledge(settings, rule);
        try { await db.saveSetting('aiKnowledge', JSON.stringify(newKb), null); } catch(e) { /* ignore auth errors for learning */ }
      }
      count++;
    }
    setPendingPlan(null);
    setSelected(p => { const n = new Set(p); plan.forEach(item => { const f = pending.find(f => f.file_name === item.fileName); if (f) n.delete(f.id); }); return n; });
    await reload(); refreshStats();
    return count;
  };

  // ── Single manual assign ──
  const assignFile = async (f) => {
    if (!f.assigned_sample_id || !f.assigned_char_type) { alert('请选择 Sample 和 Type'); return; }
    const fileName = f.file_name;
    setUploading(p => new Set([...p, f.id]));
    try {
      const rawFile = await getFile(f.id);
      if (rawFile) {
        await db.uploadFile(rawFile, { sample_id: f.assigned_sample_id, char_type: f.assigned_char_type, file_name: fileName, date: fmtDate(f.last_modified), notes: f.user_notes || '' });
      } else {
        await db.createCharac(f.assigned_sample_id, { type: f.assigned_char_type, file_name: fileName, date: fmtDate(f.last_modified), notes: f.user_notes || '' });
      }
    } catch(e) { console.error(e); }
    setUploading(p => { const n = new Set(p); n.delete(f.id); return n; });
    await db.updateInboxItem(f.id, { status: 'assigned', assigned_sample_id: f.assigned_sample_id, assigned_char_type: f.assigned_char_type });
    await removeFile(f.id);
    // Learn
    const rule = extractRule(fileName, f.assigned_char_type);
    if (rule) {
      const newKb = addKnowledge(settings, rule);
      try { await db.saveSetting('aiKnowledge', JSON.stringify(newKb), null); } catch(e) {}
    }
    setSelected(p => { const n = new Set(p); n.delete(f.id); return n; });
    const currentPending = pending.filter(p => p.id !== f.id);
    const nextFile = currentPending[0];
    await reload(); refreshStats();
    if (nextFile) {
      setHighlightId(nextFile.id);
      setTimeout(() => { document.getElementById(`inbox-file-${nextFile.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => setHighlightId(null), 2000); }, 100);
    }
  };

  const batchAssign = async (sampleId, charType) => {
    if (!sampleId || !charType) { alert('请选择 Sample 和 Type'); return; }
    const items = pending.filter(f => selected.has(f.id));
    for (const f of items) {
      setUploading(p => new Set([...p, f.id]));
      try {
        const rawFile = await getFile(f.id);
        if (rawFile) {
          await db.uploadFile(rawFile, { sample_id: sampleId, char_type: charType, file_name: f.file_name, date: fmtDate(f.last_modified), notes: f.user_notes || '' });
        } else {
          await db.createCharac(sampleId, { type: charType, file_name: f.file_name, date: fmtDate(f.last_modified), notes: f.user_notes || '' });
        }
      } catch(e) { console.error(e); }
      setUploading(p => { const n = new Set(p); n.delete(f.id); return n; });
      await removeFile(f.id);
    }
    await db.batchAssignInbox(items.map(f => ({ id: f.id, sample_id: sampleId, char_type: charType })));
    setSelected(new Set());
    await reload(); refreshStats();
  };

  const handleDragStart = (id) => setDragId(id);
  const handleDragOver = (e, id) => { e.preventDefault(); setDragOverId(id); };
  const handleDrop = async (targetId) => {
    if (!dragId || dragId === targetId) { setDragId(null); setDragOverId(null); return; }
    const ids = pending.map(f => f.id);
    const from = ids.indexOf(dragId); const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1); ids.splice(to, 0, dragId);
    const reordered = ids.map(id => pending.find(f => f.id === id)).filter(Boolean);
    setInbox([...reordered, ...inbox.filter(f => f.status === 'assigned')]);
    setDragId(null); setDragOverId(null);
    try { await db.reorderInbox(ids); } catch(e) { console.error(e); }
  };

  // ── AI Chat (conversation-style) ──
  const sendChat = async () => {
    if (!chatIn.trim()) return;
    const msg = chatIn; setChatIn('');
    setChat(p => [...p, { role: 'user', text: msg }]);
    setAiLoading(true);
    const pendingFiles = pending;
    const ctx = `Samples: ${samples.map(s => `${s.sample_id}(id:${s.id})`).join(', ') || 'none'}\nPending files: ${pendingFiles.map(f => f.file_name).join(', ') || 'none'}`;
    const result = await chatWithAI(msg, ctx, settings, aiMode, chat);
    setAiLoading(false);

    if (result.action === 'execute' && result.plan) {
      // User confirmed, execute the plan
      const count = await executePlan(result.plan);
      setChat(p => [...p, { role: 'ai', text: `✓ 已归档 ${count} 个文件，稍后自动同步到 Drive` }]);
    } else if (result.action === 'propose' && result.plan) {
      setPendingPlan(result.plan);
      setChat(p => [...p,
        { role: 'ai', text: result.message || '归档方案：' },
        ...result.plan.map(r => ({ role: 'ai', text: `📄 ${r.fileName} → ${r.sampleId || '?'} / ${r.charType || '?'}` })),
        { role: 'ai', text: '说"对"确认，或告诉我修改。' },
      ]);
    } else if (result.action === 'assign') {
      // Legacy single assign
      const file = pendingFiles.find(f => f.file_name.includes(result.fileName));
      const sample = samples.find(s => s.sample_id === result.sampleId);
      if (file && sample) {
        await db.updateInboxItem(file.id, { assigned_sample_id: sample.id, assigned_char_type: result.charType || 'Other' });
        await assignFile({ ...file, assigned_sample_id: sample.id, assigned_char_type: result.charType || 'Other' });
        setChat(p => [...p, { role: 'ai', text: '✓ 归档成功' }]);
      } else setChat(p => [...p, { role: 'ai', text: '找不到匹配的文件或样品' }]);
    } else {
      setChat(p => [...p, { role: 'ai', text: result.message || '没太明白' }]);
    }
  };

  // ── Quick confirm (when there's a pending plan) ──
  const quickConfirm = async () => {
    if (!pendingPlan) return;
    setAiLoading(true);
    const count = await executePlan(pendingPlan);
    setAiLoading(false);
    setChat(p => [...p, { role: 'user', text: '确认' }, { role: 'ai', text: `✓ 已归档 ${count} 个文件` }]);
  };

  // ── Derived ──
  const pending = inbox.filter(f => f.status !== 'assigned');
  const assigned = inbox.filter(f => f.status === 'assigned');
  const grouped = {};
  pending.forEach(f => { const g = dateGroup(f.added_at || f.created_at); if (!grouped[g]) grouped[g] = []; grouped[g].push(f); });
  const activeSelected = pending.filter(f => selected.has(f.id));
  const allSelected = pending.length > 0 && activeSelected.length === pending.length;
  const someSelected = activeSelected.length > 0;

  const deleteItem = (id) => {
    setInbox(p => p.filter(f => f.id !== id));
    setSelected(p => { const n = new Set(p); n.delete(id); return n; });
    db.deleteInboxItem(id).catch(e => { console.error(e); reload(); });
  };

  return (
    <div className="flex" style={{ height: '100%' }}>
      <div className="flex-col flex-1" style={{ overflow: 'hidden' }}>
        <div style={{ padding: '28px 36px 0' }}>
          <div className="flex items-center justify-between" style={{ marginBottom: 18 }}>
            <div>
              <h1 style={{ fontSize: 'var(--font-size-xl)', fontWeight: 700, letterSpacing: '-0.02em' }}>Inbox</h1>
              <p style={{ color: 'var(--text-muted)', fontSize: 'var(--font-size-sm)', marginTop: 4 }}>拖入文件 → AI 分析 → 对话归档</p>
            </div>
            <button className="btn" onClick={() => setSideOpen(!sideOpen)}>🤖 AI</button>
          </div>
          <div className={`drop-zone ${dragOver ? 'active' : ''}`}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files); }}
            onClick={() => fileRef.current?.click()}>
            <div style={{ fontSize: 'var(--font-size-base)', color: 'var(--text-secondary)' }}>{dragOver ? '松开即可添加' : '拖入文件，或点击选择'}</div>
            <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', marginTop: 6 }}>.raw .crc .ctf .tif .pptx .pdf 图片等</div>
            <input ref={fileRef} type="file" multiple style={{ display: 'none' }} onChange={e => { if (e.target.files.length) handleFiles(e.target.files); }} />
          </div>
        </div>

        {someSelected && (
          <div className="flex items-center gap-3 slide-up" style={{ padding: '12px 36px', background: 'var(--accent-light)', borderBottom: '1px solid var(--border)' }}>
            <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600, color: 'var(--accent-text)' }}>已选 {activeSelected.length} 个</span>
            <select style={{ width: 'auto', fontSize: 14, padding: '5px 10px' }} value={batchSample} onChange={e => setBatchSample(e.target.value)}>
              <option value="">Sample...</option>{samples.map(s => <option key={s.id} value={s.id}>{s.sample_id}</option>)}
            </select>
            <select style={{ width: 'auto', fontSize: 14, padding: '5px 10px' }} value={batchType} onChange={e => setBatchType(e.target.value)}>
              <option value="">Type...</option>{charTypes.map(t => <option key={t}>{t}</option>)}
            </select>
            <button className="btn btn-success btn-sm" onClick={() => batchAssign(batchSample, batchType)}>批量归档 ✓</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>取消</button>
          </div>
        )}

        <div style={{ flex: 1, overflow: 'auto', padding: '18px 36px 36px' }}>
          {pending.length === 0 && assigned.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 64, color: 'var(--text-muted)' }}>
              <div style={{ fontSize: 40, marginBottom: 10, opacity: 0.4 }}>📂</div>
              <div style={{ fontSize: 'var(--font-size-base)' }}>Inbox 是空的</div>
            </div>
          ) : (<>
            {pending.length > 0 && (
              <div className="flex items-center gap-2" style={{ marginBottom: 14 }}>
                <div className="checkbox-wrap"><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(pending.map(f => f.id)))} /></div>
                <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)' }}>{allSelected ? '取消全选' : '全选'}</span>
              </div>
            )}
            {Object.entries(grouped).map(([group, files]) => (
              <div key={group} style={{ marginBottom: 28 }} className="animate-in">
                <div className="section-title">{group}</div>
                {files.map(f => {
                  const sug = f.ai_suggestion ? (typeof f.ai_suggestion === 'string' ? JSON.parse(f.ai_suggestion) : f.ai_suggestion) : null;
                  const ct = f.assigned_char_type || sug?.charType;
                  const isUp = uploading.has(f.id);
                  return (
                    <div key={f.id} id={`inbox-file-${f.id}`} className={`card drag-item ${dragId === f.id ? 'dragging' : ''} ${dragOverId === f.id ? 'drag-over-bottom' : ''}`}
                      style={{ marginBottom: 10, padding: 16, cursor: 'grab', opacity: isUp ? 0.6 : 1, transition: 'all 0.3s ease', boxShadow: highlightId === f.id ? '0 0 0 2px var(--accent)' : undefined }}
                      draggable onDragStart={() => handleDragStart(f.id)} onDragOver={e => handleDragOver(e, f.id)}
                      onDragEnd={() => { setDragId(null); setDragOverId(null); }} onDrop={() => handleDrop(f.id)}>
                      <div className="flex gap-3" style={{ alignItems: 'flex-start' }}>
                        <div className="checkbox-wrap" style={{ marginTop: 2 }}>
                          <input type="checkbox" checked={selected.has(f.id)} onChange={() => setSelected(p => { const n = new Set(p); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n; })} />
                        </div>
                        {thumbnails[f.id] ? (
                          <img src={thumbnails[f.id]} className="img-thumb" onClick={() => setImgModal(thumbnails[f.id])} alt="" />
                        ) : (
                          <span style={{ fontSize: 20, width: 36, textAlign: 'center', flexShrink: 0 }}>{getCharIcon(ct)}</span>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {/* Clickable file name to insert into chat */}
                          <div style={{ fontWeight: 600, fontSize: 'var(--font-size-base)', cursor: 'pointer', color: 'var(--text)' }} className="truncate"
                            onClick={() => insertFileName(f.file_name)} title="点击引用到 AI 对话">
                            {f.file_name}
                          </div>
                          <div style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-muted)', marginTop: 2 }}>{fmtSize(f.file_size)} · {fmtDate(f.last_modified)}</div>
                          {isUp && <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--accent)', marginTop: 4 }}>⏳ 上传中...</div>}
                          {sug && (
                            <div className="flex gap-1 items-center" style={{ marginTop: 6, flexWrap: 'wrap' }}>
                              <span className="tag" style={{ background: sug.confidence === 'high' ? 'var(--success-light)' : 'var(--warning-light)', color: sug.confidence === 'high' ? 'var(--success)' : 'var(--warning)' }}>{sug.confidence}</span>
                              {sug.sampleId && <span className="tag" style={{ background: 'var(--bg-tertiary)' }}>{sug.sampleId}</span>}
                              {sug.charType && <span className="tag" style={{ background: 'var(--bg-tertiary)' }}>{sug.charType}</span>}
                            </div>
                          )}
                        </div>
                        <button className="btn-icon" style={{ fontSize: 14, color: 'var(--text-faint)' }} onClick={() => deleteItem(f.id)}>✕</button>
                      </div>
                      <textarea style={{ marginTop: 12, fontSize: 'var(--font-size-sm)', minHeight: 38 }} placeholder="Notes..."
                        value={f.user_notes || ''} onChange={e => { const v = e.target.value; setInbox(p => p.map(x => x.id === f.id ? { ...x, user_notes: v } : x)); }}
                        onBlur={e => db.updateInboxItem(f.id, { user_notes: e.target.value })} />
                      <div className="flex gap-2 items-center" style={{ marginTop: 12, flexWrap: 'wrap' }}>
                        <select style={{ width: 'auto', fontSize: 14, padding: '5px 10px' }} value={f.assigned_sample_id || ''}
                          onChange={async e => { setInbox(p => p.map(x => x.id === f.id ? { ...x, assigned_sample_id: e.target.value } : x)); await db.updateInboxItem(f.id, { assigned_sample_id: e.target.value }); }}>
                          <option value="">Sample...</option>{samples.map(s => <option key={s.id} value={s.id}>{s.sample_id}</option>)}
                        </select>
                        <select style={{ width: 'auto', fontSize: 14, padding: '5px 10px' }} value={f.assigned_char_type || ''}
                          onChange={async e => { setInbox(p => p.map(x => x.id === f.id ? { ...x, assigned_char_type: e.target.value } : x)); await db.updateInboxItem(f.id, { assigned_char_type: e.target.value }); }}>
                          <option value="">Type...</option>{charTypes.map(t => <option key={t}>{t}</option>)}
                        </select>
                        <button className="btn btn-primary btn-sm" onClick={() => assignFile(f)} disabled={isUp}>Assign ✓</button>
                      </div>
                      {f.assigned_sample_id && getSamplePreview(f.assigned_sample_id) && (
                        <div style={{ marginTop: 6, fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', padding: '4px 8px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', lineHeight: 1.5 }}>
                          {getSamplePreview(f.assigned_sample_id)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            {assigned.length > 0 && (
              <div style={{ marginTop: 24 }}>
                <div className="section-title">已归档 ({assigned.length})</div>
                {assigned.map(f => (
                  <div key={f.id} className="flex items-center gap-3" style={{ padding: '10px 0', fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)' }}>
                    <span style={{ color: 'var(--success)' }}>✓</span>
                    <span className="truncate" style={{ flex: 1 }}>{f.file_name}</span>
                    <span className="tag" style={{ background: 'var(--bg-tertiary)' }}>{f.assigned_char_type}</span>
                  </div>
                ))}
                <button className="btn btn-ghost btn-sm" style={{ marginTop: 12 }} onClick={() => { setInbox(p => p.filter(f => f.status !== 'assigned')); db.clearAssignedInbox().catch(e => { console.error(e); reload(); }); }}>清除</button>
              </div>
            )}
          </>)}
        </div>
      </div>

      {/* AI Sidebar */}
      <div style={{ width: sideOpen ? 400 : 0, minWidth: sideOpen ? 400 : 0, borderLeft: sideOpen ? '1px solid var(--border)' : 'none', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column', transition: 'width .2s ease, min-width .2s ease', overflow: 'hidden' }}>
        <div className="flex items-center justify-between" style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)' }}>
          <div className="flex items-center gap-3">
            <span style={{ fontWeight: 600, fontSize: 'var(--font-size-base)' }}>🤖 AI</span>
            {/* Mode toggle */}
            <div style={{ display: 'flex', background: 'var(--bg-tertiary)', borderRadius: 6, padding: 2 }}>
              <button style={{
                padding: '2px 10px', borderRadius: 4, fontSize: 'var(--font-size-xs)', border: 'none', cursor: 'pointer',
                background: aiMode === 'quick' ? 'var(--surface)' : 'transparent',
                color: aiMode === 'quick' ? 'var(--text)' : 'var(--text-muted)',
                boxShadow: aiMode === 'quick' ? 'var(--shadow-sm)' : 'none',
              }} onClick={() => setAiMode('quick')}>⚡ 快速</button>
              <button style={{
                padding: '2px 10px', borderRadius: 4, fontSize: 'var(--font-size-xs)', border: 'none', cursor: 'pointer',
                background: aiMode === 'deep' ? 'var(--surface)' : 'transparent',
                color: aiMode === 'deep' ? 'var(--text)' : 'var(--text-muted)',
                boxShadow: aiMode === 'deep' ? 'var(--shadow-sm)' : 'none',
              }} onClick={() => setAiMode('deep')}>🧠 深度</button>
            </div>
          </div>
          <button className="btn-icon" onClick={() => setSideOpen(false)}>✕</button>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {chat.map((m, i) => <div key={i} className={`chat-bubble ${m.role === 'ai' ? 'chat-ai' : 'chat-user'}`}>{m.text}</div>)}
          {aiLoading && <div className="chat-bubble chat-ai" style={{ opacity: .6 }}>思考中...</div>}
          <div ref={chatEnd} />
        </div>
        {/* Quick confirm button */}
        {pendingPlan && !aiLoading && (
          <div className="flex gap-2" style={{ padding: '8px 18px', borderTop: '1px solid var(--border-light)' }}>
            <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={quickConfirm}>✓ 确认归档方案</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setPendingPlan(null)}>取消</button>
          </div>
        )}
        <div className="flex gap-2" style={{ padding: '14px 18px', borderTop: '1px solid var(--border)' }}>
          <input ref={chatInputRef}
            placeholder="点文件名引用，或直接说..."
            value={chatIn} onChange={e => setChatIn(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && sendChat()}
            style={{ flex: 1, fontSize: 'var(--font-size-sm)' }} />
          <button className="btn btn-primary btn-sm" onClick={sendChat} disabled={aiLoading}>Send</button>
        </div>
      </div>
      {imgModal && <div className="img-modal" onClick={() => setImgModal(null)}><img src={imgModal} alt="" /></div>}
    </div>
  );
}
