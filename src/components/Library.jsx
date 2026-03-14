import { useState, useEffect, useCallback } from 'react';
import * as db from '../lib/db';
import { summarizeSample } from '../lib/ai';
import { getDriveThumbnail } from '../lib/gdrive';
import { getCharIcon, COOLING, COOLING_LABELS, INIT_STATES, htSummary, mkSample, mkStep, mkCharac, fmtRelativeDate, isImg } from '../lib/helpers';

// ── Step Editor ──
function StepEdit({ step, index, stepCount, onUpdate, onRemove }) {
  const [local, setLocal] = useState(step);
  useEffect(() => { setLocal(step); }, [step]);
  const change = (k, v) => setLocal(p => ({ ...p, [k]: v }));
  const blur = () => onUpdate(index, local);
  return (
    <div className="card" style={{ marginBottom: 10, position: 'relative' }}>
      <span style={{ position: 'absolute', top: 12, right: 14, fontSize: 'var(--font-size-xs)', color: 'var(--text-faint)', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>STEP {index+1}/{stepCount}</span>
      <div className="grid-3">
        <div className="field"><label className="field-label">Step Name</label><input placeholder="IA, ICA, Flash..." value={local.name||''} onChange={e=>change('name',e.target.value)} onBlur={blur}/></div>
        <div className="field"><label className="field-label">Heating Rate (°C/s)</label><input placeholder="300" value={local.heating_rate||''} onChange={e=>change('heating_rate',e.target.value)} onBlur={blur}/></div>
        <div className="field"><label className="field-label">Peak Temp (°C)</label><input placeholder="820" value={local.peak_temp||''} onChange={e=>change('peak_temp',e.target.value)} onBlur={blur}/></div>
      </div>
      <div className="grid-3" style={{ marginTop: 12 }}>
        <div className="field"><label className="field-label">Hold Time</label><input placeholder="5min" value={local.hold_time||''} onChange={e=>change('hold_time',e.target.value)} onBlur={blur}/></div>
        <div className="field"><label className="field-label">Cooling</label>
          <select value={local.cooling||'WQ'} onChange={e=>{const v=e.target.value;setLocal(p=>({...p,cooling:v}));setTimeout(()=>onUpdate(index,{...local,cooling:v}),0);}}>
            {COOLING.map(c=><option key={c} value={c}>{COOLING_LABELS[c]}</option>)}
          </select></div>
        {local.cooling==='Custom'?(
          <div className="field"><label className="field-label">Cooling Rate (°C/s)</label><input placeholder="10" value={local.cooling_rate||''} onChange={e=>change('cooling_rate',e.target.value)} onBlur={blur}/></div>
        ):(
          <div className="field"><label className="field-label">Notes</label><input placeholder="Optional" value={local.notes||''} onChange={e=>change('notes',e.target.value)} onBlur={blur}/></div>
        )}
      </div>
      {stepCount > 1 && <button className="btn btn-danger btn-sm" style={{ marginTop: 12 }} onClick={()=>onRemove(index)}>× Remove</button>}
    </div>
  );
}

// ── Charac Editor with Drive link ──
function CharacEdit({ charac, onUpdate, onDelete, charTypes }) {
  const [local, setLocal] = useState(charac);
  useEffect(() => { setLocal(charac); }, [charac]);
  const change = (k, v) => setLocal(p => ({ ...p, [k]: v }));
  const blur = (k) => onUpdate(charac.id, { [k]: local[k] });
  const thumb = getDriveThumbnail(local.drive_link);
  const isImage = isImg(local.file_name);

  return (
    <div className="timeline-item">
      <div className="timeline-dot" style={{ borderColor: 'var(--accent)', background: 'var(--accent-light)' }} />
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 16 }}>{getCharIcon(local.type)}</span>
            <span style={{ fontWeight: 600, fontSize: 'var(--font-size-base)' }}>{local.type}</span>
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)' }}>{local.date}</span>
          </div>
          <button className="btn-icon" style={{ fontSize: 13 }} onClick={()=>onDelete(charac.id)}>✕</button>
        </div>

        {/* Thumbnail preview for images */}
        {isImage && thumb && (
          <div style={{ marginBottom: 12 }}>
            <a href={local.drive_link} target="_blank" rel="noopener">
              <img src={thumb} alt={local.file_name} style={{ maxWidth: 200, maxHeight: 120, borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', objectFit: 'cover' }}
                onError={e => { e.target.style.display = 'none'; }} />
            </a>
          </div>
        )}

        {/* File link */}
        {local.file_name && (
          <div style={{ marginBottom: 12 }}>
            {local.drive_link ? (
              <a href={local.drive_link} target="_blank" rel="noopener" className="file-link">
                📄 {local.file_name} ↗
              </a>
            ) : (
              <span style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)' }}>📄 {local.file_name}</span>
            )}
          </div>
        )}

        <div className="grid-3">
          <div className="field"><label className="field-label">Type</label>
            <select value={local.type} onChange={e=>{change('type',e.target.value);onUpdate(charac.id,{type:e.target.value});}}>{charTypes.map(t=><option key={t}>{t}</option>)}</select></div>
          <div className="field"><label className="field-label">Date</label>
            <input type="date" value={local.date||''} onChange={e=>{change('date',e.target.value);onUpdate(charac.id,{date:e.target.value});}}/></div>
          <div className="field"><label className="field-label">Instrument</label>
            <input placeholder="Bruker D8" value={local.instrument||''} onChange={e=>change('instrument',e.target.value)} onBlur={()=>blur('instrument')}/></div>
        </div>
        <div className="grid-2" style={{ marginTop: 12 }}>
          <div className="field"><label className="field-label">File Name</label>
            <input value={local.file_name||''} onChange={e=>change('file_name',e.target.value)} onBlur={()=>blur('file_name')}/></div>
          <div className="field"><label className="field-label">Params</label>
            <input placeholder="Cu Kα, 20-90°" value={local.params||''} onChange={e=>change('params',e.target.value)} onBlur={()=>blur('params')}/></div>
        </div>
        <div className="field" style={{ marginTop: 12 }}><label className="field-label">Key Results</label>
          <textarea style={{ minHeight: 44 }} placeholder="BCC + 12% RA..." value={local.key_results||''} onChange={e=>change('key_results',e.target.value)} onBlur={()=>blur('key_results')}/></div>
      </div>
    </div>
  );
}

// ── Basic Info Editor (local state + onBlur) ──
function BasicInfoEdit({ active, onSave, samples }) {
  const [local, setLocal] = useState(active);
  const [dupError, setDupError] = useState('');
  useEffect(() => { setLocal(active); setDupError(''); }, [active?.id]);

  const change = (k, v) => setLocal(p => ({ ...p, [k]: v }));
  const blur = async (k) => {
    if (k === 'sample_id') {
      // Check duplicate
      const isDup = samples.some(s => s.id !== active.id && s.sample_id === local.sample_id);
      if (isDup) { setDupError('该名称已存在'); return; }
      setDupError('');
    }
    onSave({ [k]: local[k] });
  };

  return (
    <div style={{ marginBottom: 28 }}>
      <div className="section-title"><span style={{ color: 'var(--accent)' }}>◆</span> Basic Info</div>
      <div className="grid-3">
        <div className="field"><label className="field-label">Sample ID</label>
          <input style={{ fontWeight: 700, fontSize: 17 }} className={dupError ? 'input-error' : ''} value={local.sample_id||''} onChange={e=>change('sample_id',e.target.value)} onBlur={()=>blur('sample_id')}/>
          {dupError && <div className="field-error">{dupError}</div>}
        </div>
        <div className="field"><label className="field-label">Composition</label>
          <input value={local.composition||''} onChange={e=>change('composition',e.target.value)} onBlur={()=>blur('composition')}/></div>
        <div className="field"><label className="field-label">Initial State</label>
          <select value={local.initial_state||''} onChange={e=>{change('initial_state',e.target.value);onSave({initial_state:e.target.value});}}>
            {INIT_STATES.map(s=><option key={s}>{s}</option>)}</select></div>
      </div>
      <div className="grid-3" style={{ marginTop: 14 }}>
        <div className="field"><label className="field-label">Date</label>
          <input type="date" value={local.created_date||''} onChange={e=>{change('created_date',e.target.value);onSave({created_date:e.target.value});}}/></div>
        <div className="field"><label className="field-label">Group</label>
          <input placeholder="e.g. Flash 温度系列" value={local.group_name||''} onChange={e=>change('group_name',e.target.value)} onBlur={()=>blur('group_name')}/></div>
        <div className="field"><label className="field-label">Notes</label>
          <input value={local.notes||''} onChange={e=>change('notes',e.target.value)} onBlur={()=>blur('notes')} placeholder="Any notes..."/></div>
      </div>
    </div>
  );
}


// ── Main Library ──
export default function Library({ samples, setSamples, characs, loadCharacs, templates, setTemplates, activeId, setActiveId, settings, refreshStats, reload, charTypes }) {
  const [libSearch, setLibSearch] = useState('');
  const [libFilter, setLibFilter] = useState('all');
  const [summary, setSummary] = useState(null);
  const [tplModal, setTplModal] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState(new Set());
  // Multi-select
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [batchMode, setBatchMode] = useState(false);
  const [batchGroup, setBatchGroup] = useState('');
  // Quick charac entry
  const [quickEntry, setQuickEntry] = useState(false);
  const [quickType, setQuickType] = useState('XRD');
  const [quickDate, setQuickDate] = useState(new Date().toISOString().slice(0,10));
  const [quickInstrument, setQuickInstrument] = useState('');
  const [quickResults, setQuickResults] = useState({}); // { sampleId: 'result text' }

  const active = samples.find(s => s.id === activeId);
  const activeCharacs = active ? (characs[active.id] || []) : [];
  useEffect(() => { if (active) loadCharacs(active.id); }, [active?.id]);

  const allCT = [...new Set(Object.values(characs).flat().map(c => c.type))];
  const filtered = samples.filter(s => {
    const q = libSearch.toLowerCase();
    const text = `${s.sample_id} ${s.composition} ${htSummary(s.steps)} ${s.notes} ${s.group_name||''}`.toLowerCase();
    if (q && !text.includes(q)) return false;
    if (libFilter !== 'all' && !(characs[s.id] || []).some(c => c.type === libFilter)) return false;
    return true;
  });

  // Group samples
  const groups = {};
  filtered.forEach(s => {
    const g = s.group_name || '未分组';
    if (!groups[g]) groups[g] = [];
    groups[g].push(s);
  });
  const groupNames = Object.keys(groups).sort((a, b) => a === '未分组' ? 1 : b === '未分组' ? -1 : a.localeCompare(b));

  const toggleGroup = (g) => setCollapsedGroups(p => { const n = new Set(p); n.has(g) ? n.delete(g) : n.add(g); return n; });

  const addSample = async (tpl) => {
    const nextNum = String(samples.length + 1).padStart(3, '0');
    const base = tpl ? { sample_id: `S-${nextNum}`, composition: tpl.composition, initial_state: tpl.initial_state, created_date: new Date().toISOString().slice(0,10), steps: JSON.parse(JSON.stringify(tpl.steps||[mkStep()])), notes: '', group_name: '' }
      : mkSample({ sample_id: `S-${nextNum}` });
    try { const saved = await db.createSample(base); setSamples(p => [saved, ...p]); setActiveId(saved.id); refreshStats(); } catch (e) { console.error(e); }
  };

  const updateSampleField = useCallback(async (updates) => {
    if (!active) return;
    const updated = { ...active, ...updates };
    setSamples(p => p.map(s => s.id === active.id ? updated : s));
    try { await db.updateSample(active.id, updates); } catch (e) { console.error(e); }
  }, [active, setSamples]);

  const deleteSampleById = async (id) => {
    if (!confirm('确定删除这个样品及其所有表征记录？')) return;
    setSamples(p => { const n = p.filter(s => s.id !== id); if (activeId === id) setActiveId(n[0]?.id || null); return n; });
    try { await db.deleteSample(id); refreshStats(); } catch (e) { console.error(e); }
  };

  const dupSample = async (s) => {
    const saved = await db.createSample(mkSample({ sample_id: s.sample_id+'-copy', composition: s.composition, initial_state: s.initial_state, steps: JSON.parse(JSON.stringify(s.steps||[])), notes: s.notes, group_name: s.group_name }));
    for (const c of (characs[s.id]||[])) await db.createCharac(saved.id, { type:c.type,date:c.date,file_name:c.file_name,drive_link:c.drive_link,instrument:c.instrument,params:c.params,key_results:c.key_results,notes:c.notes });
    setSamples(p => [saved, ...p]); setActiveId(saved.id); loadCharacs(saved.id);
  };

  const saveTpl = async (s) => {
    try { const saved = await db.createTemplate({ name:`${s.composition} ${htSummary(s.steps)}`,composition:s.composition,initial_state:s.initial_state,steps:s.steps }); setTemplates(p=>[...p,saved]); } catch(e) { console.error(e); }
  };

  const addCharac = async () => { if (!active) return; try { await db.createCharac(active.id, mkCharac()); loadCharacs(active.id); } catch(e) { console.error(e); } };
  const updateCharacField = useCallback(async (id, updates) => { try { await db.updateCharac(id, updates); } catch(e) { console.error(e); } }, []);
  const deleteCharacById = async (id) => { try { await db.deleteCharac(id); loadCharacs(active.id); } catch(e) { console.error(e); } };

  const genSummary = async () => { if (!active) return; setSummary('Generating...'); setSummary(await summarizeSample(active, activeCharacs, settings)); };
  const handleStepUpdate = useCallback((i, step) => { if (!active) return; const s = [...(active.steps||[])]; s[i] = step; updateSampleField({ steps: s }); }, [active, updateSampleField]);
  const handleStepRemove = useCallback((i) => { if (!active) return; updateSampleField({ steps: (active.steps||[]).filter((_,j)=>j!==i) }); }, [active, updateSampleField]);

  // ── Batch Operations ──
  const toggleSelect = (id) => setSelectedIds(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectAll = () => setSelectedIds(new Set(filtered.map(s => s.id)));
  const clearSelection = () => { setSelectedIds(new Set()); setBatchMode(false); };

  const batchChangeGroup = async () => {
    const idsToChange = new Set(selectedIds);
    // Optimistic: update UI immediately
    setSamples(p => p.map(s => idsToChange.has(s.id) ? { ...s, group_name: batchGroup } : s));
    clearSelection(); setBatchGroup('');
    // Background API calls
    for (const id of idsToChange) {
      db.updateSample(id, { group_name: batchGroup }).catch(e => console.error(e));
    }
  };

  const batchDelete = async () => {
    if (!confirm(`确定删除 ${selectedIds.size} 个样品？此操作不可撤销。`)) return;
    const idsToDelete = new Set(selectedIds);
    // Optimistic: remove from UI immediately
    setSamples(p => {
      const remaining = p.filter(s => !idsToDelete.has(s.id));
      if (idsToDelete.has(activeId)) setActiveId(remaining[0]?.id || null);
      return remaining;
    });
    clearSelection(); refreshStats();
    // Fire API calls in background
    for (const id of idsToDelete) {
      db.deleteSample(id).catch(e => console.error(e));
    }
  };

  const batchExport = () => {
    const data = samples.filter(s => selectedIds.has(s.id)).map(s => ({
      ...s, characs: characs[s.id] || [],
    }));
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `steellab-samples-${new Date().toISOString().slice(0,10)}.json`; a.click();
    URL.revokeObjectURL(url);
  };

  // ── Quick Charac Entry ──
  const openQuickEntry = () => {
    const ids = selectedIds.size > 0 ? selectedIds : new Set(filtered.map(s => s.id));
    setSelectedIds(ids);
    setQuickResults({});
    setQuickEntry(true);
  };

  const submitQuickEntry = async () => {
    const sampleIds = [...selectedIds].filter(id => quickResults[id]?.trim());
    for (const sid of sampleIds) {
      await db.createCharac(sid, {
        type: quickType, date: quickDate, instrument: quickInstrument,
        key_results: quickResults[sid], file_name: '', notes: '',
      });
      loadCharacs(sid);
    }
    setQuickEntry(false); clearSelection(); refreshStats();
  };

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
      {/* Sidebar */}
      <div style={{ width: 300, borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column', background: 'var(--bg-secondary)' }}>
        <div className="flex items-center gap-2" style={{ margin: '14px 14px 10px' }}>
          <input style={{ flex: 1, fontSize: 'var(--font-size-base)' }} placeholder="搜索..." value={libSearch} onChange={e => setLibSearch(e.target.value)} />
          <button className="btn-icon" title={batchMode ? '退出多选' : '多选模式'} style={{ fontSize: 13, color: batchMode ? 'var(--accent)' : 'var(--text-muted)' }}
            onClick={() => { setBatchMode(!batchMode); if (batchMode) clearSelection(); }}>
            {batchMode ? '✓' : '☐'}
          </button>
        </div>

        {/* Batch action bar */}
        {batchMode && selectedIds.size > 0 && (
          <div className="slide-up" style={{ padding: '10px 14px', background: 'var(--accent-light)', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600, color: 'var(--accent-text)' }}>
              已选 {selectedIds.size} 个样品
            </div>
            <div className="flex gap-2 items-center flex-wrap">
              <input style={{ width: 120, fontSize: 'var(--font-size-xs)', padding: '4px 8px' }} placeholder="设置分组..." value={batchGroup} onChange={e => setBatchGroup(e.target.value)} />
              <button className="btn btn-sm" onClick={batchChangeGroup} disabled={!batchGroup}>改组</button>
              <button className="btn btn-sm" onClick={batchExport}>导出</button>
              <button className="btn btn-danger btn-sm" onClick={batchDelete}>删除</button>
            </div>
            <div className="flex gap-2">
              <button className="btn btn-ghost btn-sm" onClick={selectAll}>全选</button>
              <button className="btn btn-ghost btn-sm" onClick={clearSelection}>取消</button>
            </div>
          </div>
        )}

        {allCT.length > 0 && (
          <div style={{ padding: '0 14px 10px', display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            <span className="tag" style={{ background: libFilter==='all'?'var(--accent-light)':'var(--bg-tertiary)', color: libFilter==='all'?'var(--accent-text)':'var(--text-muted)', cursor:'pointer' }} onClick={()=>setLibFilter('all')}>All</span>
            {allCT.map(t => <span key={t} className="tag" style={{ background:libFilter===t?'var(--accent-light)':'var(--bg-tertiary)', color:libFilter===t?'var(--accent-text)':'var(--text-muted)', cursor:'pointer' }} onClick={()=>setLibFilter(libFilter===t?'all':t)}>{t}</span>)}
          </div>
        )}

        <div style={{ flex: 1, overflow: 'auto', padding: '4px 10px' }}>
          {groupNames.map(gName => {
            const isCollapsed = collapsedGroups.has(gName);
            const groupSamples = groups[gName];
            return (
              <div key={gName}>
                {groupNames.length > 1 && (
                  <div className="group-header" onClick={() => toggleGroup(gName)}>
                    <span style={{ fontSize: 10, transition: 'transform .15s', transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0)' }}>▼</span>
                    {gName} ({groupSamples.length})
                  </div>
                )}
                {!isCollapsed && groupSamples.map(s => (
                  <div key={s.id} className="flex items-center" style={{ borderRadius: 'var(--radius-md)', cursor: 'pointer', marginBottom: 2, background: s.id===activeId?'var(--accent-light)':'transparent', borderLeft: `3px solid ${s.id===activeId?'var(--accent)':'transparent'}`, transition: 'all var(--transition-fast)' }}>
                    {batchMode && (
                      <div className="checkbox-wrap" style={{ marginLeft: 8 }}>
                        <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => toggleSelect(s.id)} />
                      </div>
                    )}
                    <div style={{ padding: '12px 14px', flex: 1, minWidth: 0 }}
                      onClick={() => { if (batchMode) { toggleSelect(s.id); } else { setActiveId(s.id); setSummary(null); } }}>
                      <div style={{ fontWeight: 600, fontSize: 'var(--font-size-base)' }}>{s.sample_id || 'Untitled'}</div>
                      <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', marginTop: 3 }} className="truncate">{s.composition} · {htSummary(s.steps)}</div>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
          {filtered.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>{samples.length ? 'No matches' : '还没有样品'}</div>}
        </div>

        <div style={{ padding: '12px 14px', borderTop: '1px solid var(--border)', display: 'flex', gap: 6 }}>
          <button className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => addSample()}>+ New</button>
          <button className="btn" onClick={openQuickEntry} title="快速批量添加表征">⚡</button>
          {templates.length > 0 && <button className="btn" onClick={() => setTplModal(true)}>📋</button>}
        </div>
      </div>

      {/* Detail */}
      <div style={{ flex: 1, overflow: 'auto', padding: '28px 36px' }}>
        {!active ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)', gap: 14 }}>
            <div style={{ fontSize: 44, opacity: 0.3 }}>⚗️</div>
            <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 600 }}>选择或创建一个样品</div>
          </div>
        ) : (<>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" onClick={genSummary}>📝 AI Summary</button>
              <button className="btn btn-ghost" onClick={()=>saveTpl(active)}>Save Template</button>
              <button className="btn btn-ghost" onClick={()=>dupSample(active)}>Duplicate</button>
            </div>
            <button className="btn btn-danger" onClick={()=>deleteSampleById(active.id)}>Delete</button>
          </div>

          {summary && (
            <div className="card slide-up" style={{ marginBottom: 24, background: 'var(--accent-light)', borderColor: 'var(--accent)' }}>
              <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 700, color: 'var(--accent-text)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '.04em' }}>AI Summary</div>
              <div style={{ lineHeight: 1.8, fontSize: 'var(--font-size-base)' }}>{summary}</div>
              <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={()=>setSummary(null)}>Dismiss</button>
            </div>
          )}

          {/* Label Preview */}
          <div style={{ marginBottom: 28 }}>
            <div className="section-title">Label Preview</div>
            <div className="label-preview">
              <div style={{ fontWeight:700, fontSize:14, borderBottom:'1px solid #ddd', paddingBottom:5, marginBottom:5 }}>{active.sample_id||'—'}</div>
              <div><b>Alloy:</b> {active.composition}</div>
              <div><b>Process:</b> {htSummary(active.steps)}</div>
              <div><b>Date:</b> {active.created_date}</div>
            </div>
          </div>
          <div className="divider" />

          <BasicInfoEdit active={active} onSave={updateSampleField} samples={samples} />
          <div className="divider" />

          {/* Heat Treatment */}
          <div style={{ marginBottom: 28 }}>
            <div className="section-title">
              <span style={{ color: 'var(--accent)' }}>◆</span> Heat Treatment
              <span style={{ fontWeight:400, textTransform:'none', letterSpacing:0, color:'var(--text-faint)', fontSize:'var(--font-size-xs)' }}> — {htSummary(active.steps)}</span>
            </div>
            {(active.steps||[]).map((step,i) => <StepEdit key={`step-${active.id}-${i}`} step={step} index={i} stepCount={(active.steps||[]).length} onUpdate={handleStepUpdate} onRemove={handleStepRemove}/>)}
            <button className="btn btn-ghost" onClick={()=>updateSampleField({steps:[...(active.steps||[]),mkStep()]})}>+ Add Step</button>
          </div>
          <div className="divider" />

          {/* Characterizations */}
          <div style={{ marginBottom: 28 }}>
            <div className="section-title">
              <span style={{ color: 'var(--accent)' }}>◆</span> Characterizations
              <span className="badge" style={{ background:'var(--accent)' }}>{activeCharacs.length}</span>
            </div>
            {activeCharacs.length===0 ? <div style={{ color:'var(--text-muted)', padding:'20px 0' }}>还没有表征记录</div>
              : activeCharacs.map(ch => <CharacEdit key={ch.id} charac={ch} onUpdate={updateCharacField} onDelete={deleteCharacById} charTypes={charTypes}/>)}
            <button className="btn btn-ghost" onClick={addCharac}>+ Add Characterization</button>
          </div>
        </>)}
      </div>

      {tplModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.4)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:999 }} onClick={()=>setTplModal(false)}>
          <div className="card slide-up" style={{ minWidth:400, padding:28, boxShadow:'var(--shadow-lg)' }} onClick={e=>e.stopPropagation()}>
            <div style={{ fontSize:'var(--font-size-lg)', fontWeight:700, marginBottom:18 }}>Select Template</div>
            {templates.length===0 ? <div style={{ color:'var(--text-muted)', padding:18 }}>暂无模板</div> : templates.map(t => (
              <div key={t.id} className="card card-hover" style={{ cursor:'pointer', marginBottom:8 }} onClick={()=>{addSample(t);setTplModal(false);}}>
                <div style={{ fontWeight:600 }}>{t.name}</div>
                <div style={{ fontSize:'var(--font-size-xs)', color:'var(--text-muted)' }}>{t.composition}</div>
              </div>
            ))}
            <button className="btn btn-ghost" style={{ marginTop:14 }} onClick={()=>setTplModal(false)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Quick Charac Entry Modal */}
      {quickEntry && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.4)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:999 }} onClick={()=>setQuickEntry(false)}>
          <div className="card slide-up" style={{ width: 600, maxHeight: '80vh', padding: 28, boxShadow:'var(--shadow-lg)', display:'flex', flexDirection:'column' }} onClick={e=>e.stopPropagation()}>
            <div style={{ fontSize:'var(--font-size-lg)', fontWeight:700, marginBottom:18 }}>⚡ 快速录入表征</div>
            <div className="grid-3" style={{ marginBottom: 18 }}>
              <div className="field"><label className="field-label">Type</label>
                <select value={quickType} onChange={e=>setQuickType(e.target.value)}>{charTypes.map(t=><option key={t}>{t}</option>)}</select></div>
              <div className="field"><label className="field-label">Date</label>
                <input type="date" value={quickDate} onChange={e=>setQuickDate(e.target.value)}/></div>
              <div className="field"><label className="field-label">Instrument</label>
                <input placeholder="Bruker D8..." value={quickInstrument} onChange={e=>setQuickInstrument(e.target.value)}/></div>
            </div>
            <div style={{ fontSize:'var(--font-size-sm)', color:'var(--text-muted)', marginBottom:10 }}>为每个样品填写 Key Results（留空则跳过）：</div>
            <div style={{ flex:1, overflow:'auto', display:'flex', flexDirection:'column', gap:8 }}>
              {[...selectedIds].map(sid => {
                const s = samples.find(x => x.id === sid);
                if (!s) return null;
                return (
                  <div key={sid} className="flex items-center gap-3" style={{ padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
                    <div style={{ width: 100, flexShrink: 0 }}>
                      <div style={{ fontWeight: 600, fontSize:'var(--font-size-sm)' }}>{s.sample_id}</div>
                      <div style={{ fontSize:'var(--font-size-xs)', color:'var(--text-muted)' }}>{s.composition}</div>
                    </div>
                    <input style={{ flex:1, fontSize:'var(--font-size-sm)' }} placeholder="Key results..."
                      value={quickResults[sid] || ''} onChange={e => setQuickResults(p => ({ ...p, [sid]: e.target.value }))} />
                  </div>
                );
              })}
            </div>
            <div className="flex gap-2 justify-between" style={{ marginTop: 18 }}>
              <button className="btn btn-ghost" onClick={()=>setQuickEntry(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={submitQuickEntry}>
                保存 ({[...selectedIds].filter(id => quickResults[id]?.trim()).length} 条)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
