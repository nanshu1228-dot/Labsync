import { useEffect } from 'react';
import { htSummary, fmtRelativeDate, getCharIcon } from '../lib/helpers';

export default function Dashboard({ stats, samples, setTab, setActiveId, refreshStats }) {
  useEffect(() => { refreshStats(); }, [refreshStats]);

  if (!stats) return <div style={{ padding: 48, color: 'var(--text-muted)', fontSize: 'var(--font-size-md)' }}>Loading...</div>;

  const typeEntries = Object.entries(stats.typeCounts || {}).sort((a, b) => b[1] - a[1]);
  const maxType = Math.max(...typeEntries.map(([, c]) => c), 1);
  const monthly = stats.monthlyActivity || [];
  const maxMonthly = Math.max(...monthly.map(m => m.c), 1);

  return (
    <div style={{ height: '100%', overflow: 'auto', padding: '40px 48px' }}>
      <h1 style={{ fontSize: 'var(--font-size-xl)', fontWeight: 700, marginBottom: 6, letterSpacing: '-0.02em' }}>Dashboard</h1>
      <p style={{ color: 'var(--text-muted)', marginBottom: 36, fontSize: 'var(--font-size-base)' }}>实验数据总览</p>

      <div className="grid-4" style={{ marginBottom: 32 }}>
        {[
          { label: '样品总数', value: stats.sampleCount, icon: '⚗️' },
          { label: '表征记录', value: stats.characCount, icon: '📊' },
          { label: '待归档', value: stats.pendingCount, icon: '📥', click: true, highlight: stats.pendingCount > 0 },
          { label: '本周新增', value: stats.recentCharacs, icon: '📈' },
        ].map(({ label, value, icon, click, highlight }) => (
          <div key={label} className="stat-card" style={{ cursor: click ? 'pointer' : 'default' }}
            onClick={() => click && setTab('inbox')}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em' }}>{label}</span>
              <span style={{ fontSize: 20 }}>{icon}</span>
            </div>
            <div style={{ fontSize: 36, fontWeight: 700, color: highlight ? 'var(--accent)' : 'var(--text)', fontFamily: 'var(--font-mono)', lineHeight: 1 }}>{value}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        <div className="card">
          <div style={{ fontSize: 'var(--font-size-base)', fontWeight: 600, marginBottom: 20 }}>表征类型分布</div>
          {typeEntries.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '24px 0', textAlign: 'center' }}>暂无数据</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {typeEntries.map(([type, count]) => (
                <div key={type}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)' }}>{getCharIcon(type)} {type}</span>
                    <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>{count}</span>
                  </div>
                  <div style={{ height: 4, background: 'var(--bg-tertiary)', borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${(count / maxType) * 100}%`, background: 'var(--accent)', borderRadius: 2, transition: 'width 0.4s ease', opacity: 0.7 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div style={{ fontSize: 'var(--font-size-base)', fontWeight: 600, marginBottom: 20 }}>近 6 月活动</div>
          {monthly.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '24px 0', textAlign: 'center' }}>暂无数据</div>
          ) : (
            <div style={{ paddingBottom: 28 }}>
              <div className="bar-chart">
                {monthly.map((m, i) => (
                  <div key={m.month} className="bar" style={{
                    height: `${Math.max((m.c / maxMonthly) * 100, 8)}%`,
                    opacity: i === monthly.length - 1 ? 0.9 : 0.4 + (i / monthly.length) * 0.4,
                  }}>
                    <div className="bar-label">{m.month.slice(5)}</div>
                    <div style={{ position: 'absolute', top: -22, left: '50%', transform: 'translateX(-50%)', fontSize: 12, fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>{m.c}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 24 }}>
        <div style={{ fontSize: 'var(--font-size-base)', fontWeight: 600, marginBottom: 16 }}>最近编辑</div>
        {(stats.recentSamples || []).length === 0 ? (
          <div style={{ color: 'var(--text-muted)', padding: '20px 0', textAlign: 'center' }}>暂无样品</div>
        ) : (
          stats.recentSamples.map((s, i) => (
            <div key={s.id} style={{
              padding: '14px 0', borderBottom: i < stats.recentSamples.length - 1 ? '1px solid var(--border-light)' : 'none',
              cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            }} onClick={() => { setActiveId(s.id); setTab('library'); }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 'var(--font-size-base)' }}>{s.sample_id || 'Untitled'}</div>
                <div style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-muted)', marginTop: 2 }}>{s.composition} · {htSummary(s.steps)}</div>
              </div>
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-faint)', fontFamily: 'var(--font-mono)' }}>
                {fmtRelativeDate(s.updated_at || s.created_date)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
