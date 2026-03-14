import { useState, useEffect, useRef } from 'react';
import * as db from '../lib/db';

export default function CmdK({ onClose, setTab, setActiveId }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [sel, setSel] = useState(0);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const t = setTimeout(async () => {
      try { const r = await db.search(query); setResults(Array.isArray(r) ? r : []); setSel(0); }
      catch { setResults([]); }
    }, 200);
    return () => clearTimeout(t);
  }, [query]);

  const go = (item) => {
    if (item._type === 'sample') { setActiveId(item.id); setTab('library'); }
    else if (item._type === 'charac') { setActiveId(item.sample_id); setTab('library'); }
    else if (item._type === 'inbox') { setTab('inbox'); }
    onClose();
  };

  const handleKey = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s+1, results.length-1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s-1, 0)); }
    if (e.key === 'Enter' && results[sel]) go(results[sel]);
    if (e.key === 'Escape') onClose();
  };

  const getTitle = (item) => {
    if (item._type === 'sample') return item.sample_id || 'Untitled';
    if (item._type === 'charac') return `${item.type} — ${item.file_name || ''}`;
    return item.file_name || '';
  };
  const getSub = (item) => {
    if (item._type === 'sample') return item.composition || '';
    if (item._type === 'charac') return item.key_results || '';
    return item.user_notes || '';
  };

  return (
    <div className="cmdk-overlay" onClick={onClose}>
      <div className="cmdk-box slide-up" onClick={e => e.stopPropagation()}>
        <input ref={ref} className="cmdk-input" placeholder="搜索样品、文件、表征..." value={query} onChange={e => setQuery(e.target.value)} onKeyDown={handleKey} />
        <div className="cmdk-results">
          {results.length === 0 && query && <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>没有结果</div>}
          {results.map((item, i) => (
            <div key={`${item._type}-${item.id}`} className={`cmdk-item ${i===sel?'selected':''}`} onClick={()=>go(item)} onMouseEnter={()=>setSel(i)}>
              <span style={{ fontSize: 17, width: 26, textAlign: 'center' }}>{item._type==='sample'?'⚗️':item._type==='charac'?'📊':'📂'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 'var(--font-size-base)' }} className="truncate">{getTitle(item)}</div>
                <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)' }} className="truncate">{getSub(item)}</div>
              </div>
              <span className="tag" style={{ background:'var(--bg-tertiary)', color:'var(--text-muted)' }}>{item._type}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
