import { useState, useEffect, useCallback } from 'react';
import * as db from '../lib/db';
import { getDriveThumbnail } from '../lib/gdrive';
import { fmtRelativeDate, isImg } from '../lib/helpers';

function AnalysisEditor({ item, samples, onUpdate, onDelete }) {
  const [local, setLocal] = useState(item);
  useEffect(() => { setLocal(item); }, [item]);
  const change = (k, v) => setLocal(p => ({ ...p, [k]: v }));
  const blur = (k) => onUpdate(item.id, { [k]: local[k] });
  const thumb = getDriveThumbnail(local.drive_link);

  const toggleSample = (sampleId) => {
    const ids = local.related_sample_ids || [];
    const newIds = ids.includes(sampleId) ? ids.filter(id => id !== sampleId) : [...ids, sampleId];
    setLocal(p => ({ ...p, related_sample_ids: newIds }));
    onUpdate(item.id, { related_sample_ids: newIds });
  };

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="flex justify-between items-start" style={{ marginBottom: 14 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <input style={{ fontWeight: 600, fontSize: 'var(--font-size-md)', border: 'none', padding: 0, background: 'transparent', width: '100%' }}
            placeholder="标题，如：Flash 温度对 RA 的影响..."
            value={local.title || ''} onChange={e => change('title', e.target.value)} onBlur={() => blur('title')} />
        </div>
        <div className="flex items-center gap-2">
          <select style={{ width: 'auto', fontSize: 'var(--font-size-xs)', padding: '3px 8px' }}
            value={local.type || 'note'} onChange={e => { change('type', e.target.value); onUpdate(item.id, { type: e.target.value }); }}>
            <option value="note">📝 Note</option>
            <option value="figure">📊 Figure</option>
            <option value="summary">📋 Summary</option>
            <option value="comparison">🔬 Comparison</option>
          </select>
          <button className="btn-icon" style={{ fontSize: 13, color: 'var(--text-faint)' }} onClick={() => onDelete(item.id)}>✕</button>
        </div>
      </div>

      {/* Image preview */}
      {isImg(local.file_name || '') && thumb && (
        <div style={{ marginBottom: 14 }}>
          <a href={local.drive_link} target="_blank" rel="noopener">
            <img src={thumb} alt="" style={{ maxWidth: 300, maxHeight: 200, borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', objectFit: 'contain' }}
              onError={e => { e.target.style.display = 'none'; }} />
          </a>
        </div>
      )}

      {/* File link */}
      {local.file_name && (
        <div style={{ marginBottom: 12 }}>
          {local.drive_link ? (
            <a href={local.drive_link} target="_blank" rel="noopener" className="file-link">📄 {local.file_name} ↗</a>
          ) : (
            <span style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)' }}>📄 {local.file_name}</span>
          )}
        </div>
      )}

      <div className="grid-2" style={{ marginBottom: 14 }}>
        <div className="field"><label className="field-label">File Name</label>
          <input value={local.file_name || ''} onChange={e => change('file_name', e.target.value)} onBlur={() => blur('file_name')} placeholder="RA_vs_temp.opju" /></div>
        <div className="field"><label className="field-label">Drive Link</label>
          <input value={local.drive_link || ''} onChange={e => change('drive_link', e.target.value)} onBlur={() => blur('drive_link')} placeholder="https://drive.google.com/..." /></div>
      </div>

      <div className="field" style={{ marginBottom: 14 }}>
        <label className="field-label">Content / Notes</label>
        <textarea style={{ minHeight: 80 }} placeholder="分析内容..."
          value={local.content || ''} onChange={e => change('content', e.target.value)} onBlur={() => blur('content')} />
      </div>

      {/* Related samples */}
      <div className="field">
        <label className="field-label">关联样品</label>
        <div className="flex gap-1 flex-wrap" style={{ marginTop: 4 }}>
          {samples.map(s => {
            const isLinked = (local.related_sample_ids || []).includes(s.id);
            return (
              <span key={s.id} className="tag" style={{
                cursor: 'pointer',
                background: isLinked ? 'var(--accent-light)' : 'var(--bg-tertiary)',
                color: isLinked ? 'var(--accent-text)' : 'var(--text-muted)',
                border: isLinked ? '1px solid var(--accent)' : '1px solid transparent',
                transition: 'all var(--transition-fast)',
              }} onClick={() => toggleSample(s.id)}>
                {s.sample_id}
              </span>
            );
          })}
        </div>
      </div>

      <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-faint)', marginTop: 10 }}>
        {fmtRelativeDate(local.updated_at || local.created_at)}
      </div>
    </div>
  );
}


export default function Analysis({ samples, setTab, setActiveId, settings }) {
  const [analyses, setAnalyses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQ, setSearchQ] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterSampleId, setFilterSampleId] = useState('all');

  useEffect(() => {
    (async () => {
      try { setAnalyses(await db.getAnalyses()); } catch (e) { console.error(e); }
      setLoading(false);
    })();
  }, []);

  const addAnalysis = async () => {
    try {
      const saved = await db.createAnalysis({ title: '', type: 'note', content: '', related_sample_ids: [] });
      setAnalyses(p => [saved, ...p]);
    } catch (e) { console.error(e); }
  };

  const updateField = useCallback(async (id, updates) => {
    try { await db.updateAnalysis(id, updates); } catch (e) { console.error(e); }
  }, []);

  const deleteAnalysis = async (id) => {
    setAnalyses(p => p.filter(a => a.id !== id));
    db.deleteAnalysis(id).catch(e => console.error(e));
  };

  const filtered = analyses.filter(a => {
    if (searchQ) {
      const q = searchQ.toLowerCase();
      if (!(a.title || '').toLowerCase().includes(q) && !(a.content || '').toLowerCase().includes(q)) return false;
    }
    if (filterType !== 'all' && a.type !== filterType) return false;
    if (filterSampleId !== 'all' && !(a.related_sample_ids || []).includes(Number(filterSampleId))) return false;
    return true;
  });

  // Get all unique related sample IDs for the filter
  const relatedSampleIds = [...new Set(analyses.flatMap(a => a.related_sample_ids || []))];

  if (loading) return <div style={{ padding: 48, color: 'var(--text-muted)' }}>Loading...</div>;

  return (
    <div style={{ height: '100%', overflow: 'auto', padding: '36px 48px' }}>
      <div style={{ maxWidth: 800, margin: '0 auto' }}>
        <div className="flex justify-between items-center" style={{ marginBottom: 24 }}>
          <div>
            <h1 style={{ fontSize: 'var(--font-size-xl)', fontWeight: 700, letterSpacing: '-0.02em' }}>分析</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: 'var(--font-size-sm)', marginTop: 4 }}>跨样品的分析笔记、对比图、总结</p>
          </div>
          <button className="btn btn-primary" onClick={addAnalysis}>+ New</button>
        </div>

        {/* Filters */}
        <div className="flex gap-3 items-center flex-wrap" style={{ marginBottom: 20 }}>
          <input style={{ width: 200, fontSize: 'var(--font-size-sm)' }} placeholder="搜索..." value={searchQ} onChange={e => setSearchQ(e.target.value)} />
          <div className="flex gap-1">
            {['all', 'note', 'figure', 'summary', 'comparison'].map(t => (
              <span key={t} className="tag" style={{
                cursor: 'pointer',
                background: filterType === t ? 'var(--accent-light)' : 'var(--bg-tertiary)',
                color: filterType === t ? 'var(--accent-text)' : 'var(--text-muted)',
              }} onClick={() => setFilterType(t)}>
                {t === 'all' ? 'All' : t === 'note' ? '📝' : t === 'figure' ? '📊' : t === 'summary' ? '📋' : '🔬'} {t === 'all' ? '' : t}
              </span>
            ))}
          </div>
          {relatedSampleIds.length > 0 && (
            <select style={{ width: 'auto', fontSize: 'var(--font-size-sm)', padding: '4px 10px' }} value={filterSampleId} onChange={e => setFilterSampleId(e.target.value)}>
              <option value="all">All samples</option>
              {samples.filter(s => relatedSampleIds.includes(s.id)).map(s => <option key={s.id} value={s.id}>{s.sample_id}</option>)}
            </select>
          )}
        </div>

        {/* Analysis List */}
        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 64, color: 'var(--text-muted)' }}>
            <div style={{ fontSize: 40, marginBottom: 10, opacity: 0.3 }}>📝</div>
            <div style={{ fontSize: 'var(--font-size-base)' }}>{analyses.length ? 'No matches' : '还没有分析笔记'}</div>
            <div style={{ fontSize: 'var(--font-size-sm)', marginTop: 8 }}>Origin 对比图、跨样品的分析总结都可以放这里</div>
          </div>
        ) : (
          filtered.map(a => (
            <AnalysisEditor key={a.id} item={a} samples={samples} onUpdate={updateField} onDelete={deleteAnalysis} />
          ))
        )}
      </div>
    </div>
  );
}
