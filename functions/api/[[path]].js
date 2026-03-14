// Cloudflare Pages Functions — D1 API for Steel Lab v6 (Open Source)

const DEFAULT_CHAR_TYPES = ['XRD','EBSD','SEM','TEM','STEM','APT','Nanoindentation','DSC','Dilatometry','Tensile','PPTX','PDF','Other'];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
}
function err(msg, status = 400) { return json({ error: msg }, status); }
function getCFEmail(request) { return request.headers.get('cf-access-authenticated-user-email') || null; }

// 如果没配 ADMIN_EMAIL，说明没用 CF Access，视为单用户模式
function isAdmin(request, env) {
  if (!env.ADMIN_EMAIL) return true;
  return getCFEmail(request) === env.ADMIN_EMAIL;
}

// 从 DB settings 读取用户自定义的 charTypes，fallback 到默认值
async function getCharTypes(db) {
  try {
    const row = await db.prepare("SELECT value FROM settings WHERE key = 'charTypes'").first();
    if (row && row.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) { /* ignore */ }
  return DEFAULT_CHAR_TYPES;
}

async function initDB(db) {
  await db.exec("CREATE TABLE IF NOT EXISTS samples (id INTEGER PRIMARY KEY AUTOINCREMENT, sample_id TEXT DEFAULT '', composition TEXT DEFAULT 'Fe-4Mn-0.4C', initial_state TEXT DEFAULT '热轧态', created_date TEXT DEFAULT '', steps TEXT DEFAULT '[]', notes TEXT DEFAULT '', group_name TEXT DEFAULT '', sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));");
  await db.exec("CREATE TABLE IF NOT EXISTS characs (id INTEGER PRIMARY KEY AUTOINCREMENT, sample_id INTEGER REFERENCES samples(id) ON DELETE CASCADE, type TEXT DEFAULT 'XRD', date TEXT DEFAULT '', file_name TEXT DEFAULT '', drive_link TEXT DEFAULT '', drive_file_id TEXT DEFAULT '', link_status TEXT DEFAULT NULL, r2_key TEXT DEFAULT '', instrument TEXT DEFAULT '', params TEXT DEFAULT '', key_results TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')));");
  await db.exec("CREATE TABLE IF NOT EXISTS inbox (id INTEGER PRIMARY KEY AUTOINCREMENT, file_name TEXT DEFAULT '', file_size INTEGER DEFAULT 0, file_type TEXT DEFAULT '', last_modified TEXT DEFAULT '', added_at TEXT DEFAULT (datetime('now')), status TEXT DEFAULT 'pending', ai_suggestion TEXT DEFAULT NULL, assigned_sample_id TEXT DEFAULT NULL, assigned_char_type TEXT DEFAULT '', user_notes TEXT DEFAULT '', drive_link TEXT DEFAULT '', sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));");
  await db.exec("CREATE TABLE IF NOT EXISTS templates (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT DEFAULT '', composition TEXT DEFAULT '', initial_state TEXT DEFAULT '', steps TEXT DEFAULT '[]', created_at TEXT DEFAULT (datetime('now')));");
  await db.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT DEFAULT '');");
  await db.exec("CREATE TABLE IF NOT EXISTS analyses (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT DEFAULT '', type TEXT DEFAULT 'note', content TEXT DEFAULT '', related_sample_ids TEXT DEFAULT '[]', file_name TEXT DEFAULT '', drive_link TEXT DEFAULT '', image_description TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));");
  await db.exec("CREATE TABLE IF NOT EXISTS sync_log (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT DEFAULT (datetime('now')), finished_at TEXT, status TEXT DEFAULT 'running', new_files INTEGER DEFAULT 0, broken_links INTEGER DEFAULT 0, missing_links INTEGER DEFAULT 0, errors TEXT DEFAULT '', trigger_type TEXT DEFAULT 'manual');");
  try { await db.exec("ALTER TABLE samples ADD COLUMN group_name TEXT DEFAULT '';"); } catch(e) {}
  try { await db.exec("ALTER TABLE characs ADD COLUMN drive_file_id TEXT DEFAULT '';"); } catch(e) {}
  try { await db.exec("ALTER TABLE characs ADD COLUMN link_status TEXT DEFAULT NULL;"); } catch(e) {}
  try { await db.exec("ALTER TABLE characs ADD COLUMN r2_key TEXT DEFAULT '';"); } catch(e) {}
}

function parseSteps(row) {
  if (row && row.steps && typeof row.steps === 'string') { try { row.steps = JSON.parse(row.steps); } catch { row.steps = []; } }
  return row;
}
function parseRelated(row) {
  if (row && row.related_sample_ids && typeof row.related_sample_ids === 'string') { try { row.related_sample_ids = JSON.parse(row.related_sample_ids); } catch { row.related_sample_ids = []; } }
  return row;
}

// ════════════════════════════════════════════
//  Google Drive Sync — Service Account Auth
// ════════════════════════════════════════════

function base64url(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let str = ''; for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function str2ab(str) {
  const buf = new ArrayBuffer(str.length);
  const v = new Uint8Array(buf);
  for (let i = 0; i < str.length; i++) v[i] = str.charCodeAt(i);
  return buf;
}

async function getAccessToken(serviceKey) {
  const key = typeof serviceKey === 'string' ? JSON.parse(serviceKey) : serviceKey;
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/drive',
    aud: key.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  };
  const enc = new TextEncoder();
  const hB64 = base64url(enc.encode(JSON.stringify(header)));
  const pB64 = base64url(enc.encode(JSON.stringify(payload)));
  const sigInput = `${hB64}.${pB64}`;

  const pem = key.private_key.replace(/-----BEGIN PRIVATE KEY-----/g,'').replace(/-----END PRIVATE KEY-----/g,'').replace(/\s/g,'');
  const keyData = str2ab(atob(pem));
  const cryptoKey = await crypto.subtle.importKey('pkcs8', keyData, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, enc.encode(sigInput));
  const jwt = `${sigInput}.${base64url(sig)}`;

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  const data = await resp.json();
  if (!data.access_token) throw new Error('Token failed: ' + JSON.stringify(data));
  return data.access_token;
}

async function driveList(folderId, token) {
  const files = [];
  let pageToken = '';
  do {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,modifiedTime)&pageSize=1000${pageToken ? '&pageToken=' + pageToken : ''}`;
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error(`Drive API ${r.status}: ${await r.text()}`);
    const d = await r.json();
    files.push(...(d.files || []));
    pageToken = d.nextPageToken || '';
  } while (pageToken);
  return files;
}

async function driveListRecursive(rootId, token) {
  const results = [];
  const FOLDER = 'application/vnd.google-apps.folder';
  const sampleFolders = await driveList(rootId, token);
  for (const sf of sampleFolders) {
    if (sf.mimeType !== FOLDER) continue;
    const charFolders = await driveList(sf.id, token);
    for (const cf of charFolders) {
      if (cf.mimeType !== FOLDER) continue;
      const files = await driveList(cf.id, token);
      for (const f of files) {
        if (f.mimeType === FOLDER) continue;
        results.push({
          fileId: f.id, fileName: f.name,
          sampleFolder: sf.name, charType: cf.name,
          modifiedTime: f.modifiedTime,
          driveLink: `https://drive.google.com/file/d/${f.id}/view`,
        });
      }
    }
  }
  return results;
}

function parseSampleId(folderName) { return folderName.split('_')[0] || folderName; }

function normalizeCharType(name, charTypes) {
  const lower = name.toLowerCase();
  for (const t of charTypes) { if (t.toLowerCase() === lower) return t; }
  return name;
}

async function sendNotification(env, subject, html) {
  if (!env.RESEND_API_KEY || !env.NOTIFY_EMAIL) return;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Steel Lab <onboarding@resend.dev>', to: env.NOTIFY_EMAIL, subject, html,
      }),
    });
  } catch (e) { console.error('Email failed:', e); }
}

// ── Drive upload helpers (Service Account) ──

async function driveFindFolder(name, parentId, token) {
  let q = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  if (parentId) q += ` and '${parentId}' in parents`;
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}`, { headers: { Authorization: 'Bearer ' + token } });
  const d = await r.json();
  return d.files?.[0] || null;
}

async function driveMkDir(name, parentId, token) {
  const m = { name, mimeType: 'application/vnd.google-apps.folder' };
  if (parentId) m.parents = [parentId];
  const r = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(m),
  });
  return r.json();
}

async function driveEnsureDir(name, parentId, token) {
  return (await driveFindFolder(name, parentId, token)) || (await driveMkDir(name, parentId, token));
}

// 检测同名文件，自动加 _v2, _v3 后缀
async function driveDeduplicateName(fileName, folderId, token) {
  const files = await driveList(folderId, token);
  const names = new Set(files.map(f => f.name));
  if (!names.has(fileName)) return fileName;
  // 拆分文件名和扩展名: "scan.raw" → ["scan", ".raw"]
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';
  for (let v = 2; v <= 999; v++) {
    const candidate = `${base}_v${v}${ext}`;
    if (!names.has(candidate)) return candidate;
  }
  // fallback: 加时间戳
  return `${base}_${Date.now()}${ext}`;
}

async function driveUploadFromR2(r2Object, fileName, sampleRow, charType, rootId, token) {
  const steps = (() => {
    let arr = sampleRow.steps || [];
    if (typeof arr === 'string') try { arr = JSON.parse(arr); } catch { arr = []; }
    return arr.map(s => [s.peak_temp && s.peak_temp + 'C', s.hold_time, s.cooling].filter(Boolean).join('-')).join('_');
  })();
  const dirName = `${sampleRow.sample_id}_${(sampleRow.composition || '').replace(/[^a-zA-Z0-9]/g, '')}${steps ? '_' + steps : ''}`;
  const sDir = await driveEnsureDir(dirName, rootId, token);
  const cDir = await driveEnsureDir(charType, sDir.id, token);

  // 同名文件自动加版本号
  const finalName = await driveDeduplicateName(fileName, cDir.id, token);
  const meta = { name: finalName };
  if (cDir.id) meta.parents = [cDir.id];
  const boundary = '----steellab' + Date.now();
  const metaJson = JSON.stringify(meta);
  const body = await r2Object.arrayBuffer();

  const multipart = new Uint8Array(await new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n`,
    `--${boundary}\r\nContent-Type: ${r2Object.httpMetadata?.contentType || 'application/octet-stream'}\r\n\r\n`,
    body,
    `\r\n--${boundary}--`,
  ]).arrayBuffer());

  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
  const d = await r.json();
  if (!d.id) throw new Error('Drive upload failed: ' + JSON.stringify(d));
  return { driveLink: `https://drive.google.com/file/d/${d.id}/view`, driveFileId: d.id };
}

// ── Incremental Drive scan: only files modified since last sync ──

async function driveListIncremental(rootId, token, since) {
  const files = [];
  let pageToken = '';
  const sinceStr = since || '1970-01-01T00:00:00';
  do {
    const q = encodeURIComponent(`modifiedTime > '${sinceStr}' and trashed=false and mimeType != 'application/vnd.google-apps.folder'`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,modifiedTime,parents)&pageSize=1000${pageToken ? '&pageToken=' + pageToken : ''}`;
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error(`Drive API ${r.status}: ${await r.text()}`);
    const d = await r.json();
    files.push(...(d.files || []));
    pageToken = d.nextPageToken || '';
  } while (pageToken);

  // Resolve parent chain: file → charType folder → sample folder (with cache)
  const folderCache = {};
  async function getFolderInfo(folderId) {
    if (folderCache[folderId]) return folderCache[folderId];
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}?fields=name,parents`, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) return null;
    const d = await r.json();
    folderCache[folderId] = { name: d.name, parents: d.parents || [] };
    return folderCache[folderId];
  }

  const results = [];
  for (const f of files) {
    if (!f.parents?.[0]) continue;
    try {
      const charFolder = await getFolderInfo(f.parents[0]);
      if (!charFolder?.parents?.[0]) continue;
      const sampleFolder = await getFolderInfo(charFolder.parents[0]);
      if (!sampleFolder?.parents?.includes(rootId)) continue;
      results.push({
        fileId: f.id, fileName: f.name,
        sampleFolder: sampleFolder.name, charType: charFolder.name,
        modifiedTime: f.modifiedTime,
        driveLink: `https://drive.google.com/file/d/${f.id}/view`,
      });
    } catch (e) { /* skip unresolvable files */ }
  }
  return results;
}

// ── Main sync logic ──

async function runSync(db, env, triggerType = 'manual') {
  const charTypes = await getCharTypes(db);
  const logRes = await db.prepare("INSERT INTO sync_log (trigger_type) VALUES (?)").bind(triggerType).run();
  const logId = logRes.meta.last_row_id;
  let newFiles = 0, brokenLinks = 0, missingLinks = 0, r2Uploaded = 0;
  const errors = [];
  const isFullSync = (triggerType === 'manual');

  try {
    const token = await getAccessToken(env.GD_SERVICE_KEY);
    const rootId = env.GD_ROOT_FOLDER_ID;

    // ── Step 1: R2 → Drive (upload pending files) ──
    if (env.R2) {
      const pendingR2 = (await db.prepare("SELECT c.*, s.sample_id as sid, s.composition, s.steps FROM characs c JOIN samples s ON c.sample_id = s.id WHERE c.link_status = 'r2_pending' AND c.r2_key != ''").all()).results;
      for (const c of pendingR2) {
        try {
          const obj = await env.R2.get(c.r2_key);
          if (!obj) { errors.push(`R2 missing: ${c.r2_key}`); continue; }
          const sampleRow = { sample_id: c.sid, composition: c.composition, steps: c.steps };
          const result = await driveUploadFromR2(obj, c.file_name, sampleRow, c.type, rootId, token);
          await db.prepare("UPDATE characs SET drive_link = ?, drive_file_id = ?, link_status = 'ok', r2_key = '' WHERE id = ?")
            .bind(result.driveLink, result.driveFileId, c.id).run();
          await env.R2.delete(c.r2_key);
          r2Uploaded++;
        } catch (e) { errors.push(`R2→Drive fail ${c.file_name}: ${e.message}`); }
      }
    }

    // ── Step 2: Drive → DB (scan for new files) ──
    let driveFiles;
    if (isFullSync) {
      // 手动触发：全量扫描（含断链检测）
      driveFiles = await driveListRecursive(rootId, token);
    } else {
      // Cron 触发：增量扫描（只查上次同步后的新文件）
      const lastSync = await db.prepare("SELECT finished_at FROM sync_log WHERE status = 'done' ORDER BY id DESC LIMIT 1").first();
      const since = lastSync?.finished_at || null;
      driveFiles = await driveListIncremental(rootId, token, since);
    }

    const samples = (await db.prepare('SELECT * FROM samples').all()).results;
    const characs = (await db.prepare('SELECT * FROM characs').all()).results;

    const sampleByName = {};
    for (const s of samples) sampleByName[s.sample_id] = s;

    const caracByDriveId = {};
    const caracByKey = {};
    for (const c of characs) {
      if (c.drive_file_id) caracByDriveId[c.drive_file_id] = c;
      caracByKey[`${c.sample_id}:${c.type}:${c.file_name}`] = c;
    }

    const seenDriveIds = new Set();

    for (const df of driveFiles) {
      seenDriveIds.add(df.fileId);
      const sid = parseSampleId(df.sampleFolder);
      const sample = sampleByName[sid];
      if (!sample) { errors.push(`Unknown folder: ${df.sampleFolder} → ${sid}`); continue; }
      const ct = normalizeCharType(df.charType, charTypes);

      if (caracByDriveId[df.fileId]) {
        await db.prepare("UPDATE characs SET link_status = 'ok', drive_link = ?, drive_file_id = ? WHERE id = ?")
          .bind(df.driveLink, df.fileId, caracByDriveId[df.fileId].id).run();
        continue;
      }
      const fk = `${sample.id}:${ct}:${df.fileName}`;
      if (caracByKey[fk]) {
        await db.prepare("UPDATE characs SET drive_link = ?, drive_file_id = ?, link_status = 'ok' WHERE id = ?")
          .bind(df.driveLink, df.fileId, caracByKey[fk].id).run();
        continue;
      }

      const dateStr = df.modifiedTime ? df.modifiedTime.slice(0, 10) : new Date().toISOString().slice(0, 10);
      await db.prepare('INSERT INTO characs (sample_id,type,date,file_name,drive_link,drive_file_id,link_status,notes) VALUES (?,?,?,?,?,?,?,?)')
        .bind(sample.id, ct, dateStr, df.fileName, df.driveLink, df.fileId, 'ok', '[auto-synced]').run();
      newFiles++;
    }

    // ── Step 3: DB → Drive check (broken / missing) — 仅全量同步时执行 ──
    if (isFullSync) {
      for (const c of characs) {
        if (c.link_status === 'r2_pending') continue;
        if (c.drive_file_id && !seenDriveIds.has(c.drive_file_id)) {
          await db.prepare("UPDATE characs SET link_status = 'broken' WHERE id = ?").bind(c.id).run();
          brokenLinks++;
        }
        if (!c.drive_link && !c.drive_file_id && !c.r2_key) {
          await db.prepare("UPDATE characs SET link_status = 'missing' WHERE id = ?").bind(c.id).run();
          missingLinks++;
        }
      }
    }

    await db.prepare("UPDATE sync_log SET finished_at = datetime('now'), status = 'done', new_files = ?, broken_links = ?, missing_links = ?, errors = ? WHERE id = ?")
      .bind(newFiles, brokenLinks, missingLinks, errors.join('\n'), logId).run();

    const siteUrl = env.SITE_URL || '';
    if (newFiles > 0 || brokenLinks > 0 || r2Uploaded > 0 || errors.length > 0) {
      const lines = [];
      if (r2Uploaded) lines.push(`📤 R2→Drive ${r2Uploaded} 个文件`);
      if (newFiles) lines.push(`✅ 新入库 ${newFiles} 个文件`);
      if (brokenLinks) lines.push(`⚠️ Drive 丢失 ${brokenLinks} 个`);
      if (missingLinks) lines.push(`📎 缺 Drive 链接 ${missingLinks} 个`);
      if (errors.length) lines.push(`❌ ${errors.length} 个错误<br><small>${errors.slice(0,10).join('<br>')}</small>`);
      if (siteUrl) lines.push(`<br><a href="${siteUrl}">打开 Steel Lab →</a>`);
      await sendNotification(env, `Steel Lab Sync: ↑${r2Uploaded} +${newFiles} ⚠${brokenLinks}`,
        `<div style="font-family:sans-serif;line-height:1.8">${lines.join('<br>')}</div>`);
    }

    return { ok: true, r2Uploaded, newFiles, brokenLinks, missingLinks, errors: errors.length, logId };
  } catch (e) {
    await db.prepare("UPDATE sync_log SET finished_at = datetime('now'), status = 'error', errors = ? WHERE id = ?")
      .bind(e.message || String(e), logId).run();
    await sendNotification(env, '❌ Steel Lab Sync Failed', `<pre>${e.message || e}</pre>`);
    return { ok: false, error: e.message };
  }
}


// ════════════════════════════════════════════
//  Main request handler
// ════════════════════════════════════════════

export async function onRequest(context) {
  const { request, env, params } = context;
  const db = env.DB;
  if (!db) return err('D1 not bound', 500);
  if (request.method === 'OPTIONS') return new Response(null, { headers: { 'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization' } });
  await initDB(db);
  const url = new URL(request.url);
  const path = '/' + (params.path || []).join('/');
  const method = request.method;

  try {
    // ── AUTH ──
    if (path === '/auth/me' && method === 'GET') {
      const email = getCFEmail(request);
      const admin = isAdmin(request, env);
      // 同时返回功能配置状态，让前端知道哪些功能可用
      const features = {
        driveSync: !!(env.GD_SERVICE_KEY && env.GD_ROOT_FOLDER_ID),
        r2Upload: !!env.R2,
        emailNotify: !!(env.RESEND_API_KEY && env.NOTIFY_EMAIL),
      };
      return json({ email, isAdmin: admin, features });
    }

    // ── STATS ──
    if (path === '/stats' && method === 'GET') {
      const sampleCount = (await db.prepare('SELECT COUNT(*) as c FROM samples').first()).c;
      const characCount = (await db.prepare('SELECT COUNT(*) as c FROM characs').first()).c;
      const pendingCount = (await db.prepare("SELECT COUNT(*) as c FROM inbox WHERE status != 'assigned'").first()).c;
      const recentCharacs = (await db.prepare("SELECT COUNT(*) as c FROM characs WHERE date >= date('now', '-7 days')").first()).c;
      const analysisCount = (await db.prepare('SELECT COUNT(*) as c FROM analyses').first()).c;
      const typeCounts = {};
      (await db.prepare('SELECT type, COUNT(*) as c FROM characs GROUP BY type ORDER BY c DESC').all()).results.forEach(r => typeCounts[r.type] = r.c);
      const recentSamples = (await db.prepare('SELECT * FROM samples ORDER BY updated_at DESC LIMIT 5').all()).results.map(parseSteps);
      const monthlyActivity = (await db.prepare("SELECT strftime('%Y-%m', date) as month, COUNT(*) as c FROM characs WHERE date >= date('now', '-6 months') GROUP BY month ORDER BY month").all()).results;
      return json({ sampleCount, characCount, pendingCount, recentCharacs, analysisCount, typeCounts, recentSamples, monthlyActivity });
    }

    // ── SAMPLES ──
    if (path === '/samples' && method === 'GET') return json((await db.prepare('SELECT * FROM samples ORDER BY sort_order ASC, updated_at DESC').all()).results.map(parseSteps));
    if (path.match(/^\/samples\/\d+$/) && method === 'GET') { const row = await db.prepare('SELECT * FROM samples WHERE id = ?').bind(path.split('/')[2]).first(); return row ? json(parseSteps(row)) : err('Not found', 404); }
    if (path === '/samples' && method === 'POST') {
      const b = await request.json(); const steps = typeof b.steps === 'string' ? b.steps : JSON.stringify(b.steps || []);
      const r = await db.prepare('INSERT INTO samples (sample_id,composition,initial_state,created_date,steps,notes,group_name) VALUES (?,?,?,?,?,?,?)').bind(b.sample_id||'',b.composition||'Fe-4Mn-0.4C',b.initial_state||'热轧态',b.created_date||'',steps,b.notes||'',b.group_name||'').run();
      return json(parseSteps(await db.prepare('SELECT * FROM samples WHERE id = ?').bind(r.meta.last_row_id).first()), 201);
    }
    if (path.match(/^\/samples\/\d+$/) && method === 'PUT') {
      const id = path.split('/')[2]; const b = await request.json();
      if (b.steps && typeof b.steps !== 'string') b.steps = JSON.stringify(b.steps);
      const fs = Object.keys(b).filter(k => !['id','created_at'].includes(k));
      if (!fs.length) return err('No fields');
      await db.prepare(`UPDATE samples SET ${fs.map(k=>k+' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...fs.map(k=>b[k]),id).run();
      return json(parseSteps(await db.prepare('SELECT * FROM samples WHERE id = ?').bind(id).first()));
    }
    if (path.match(/^\/samples\/\d+$/) && method === 'DELETE') {
      const id = path.split('/')[2]; await db.prepare('DELETE FROM characs WHERE sample_id = ?').bind(id).run(); await db.prepare('DELETE FROM samples WHERE id = ?').bind(id).run(); return json({ok:true});
    }
    if (path === '/samples/check-duplicate' && method === 'GET') {
      const sid = url.searchParams.get('sample_id') || ''; const excludeId = url.searchParams.get('exclude_id') || '';
      let q = "SELECT COUNT(*) as c FROM samples WHERE sample_id = ?"; let binds = [sid];
      if (excludeId) { q += " AND id != ?"; binds.push(excludeId); }
      return json({ duplicate: (await db.prepare(q).bind(...binds).first()).c > 0 });
    }

    // ── CHARACS ──
    if (path.match(/^\/samples\/\d+\/characs$/) && method === 'GET') return json((await db.prepare('SELECT * FROM characs WHERE sample_id = ? ORDER BY date DESC, id DESC').bind(path.split('/')[2]).all()).results);
    if (path.match(/^\/samples\/\d+\/characs$/) && method === 'POST') {
      const sid = path.split('/')[2]; const b = await request.json();
      const r = await db.prepare('INSERT INTO characs (sample_id,type,date,file_name,drive_link,instrument,params,key_results,notes) VALUES (?,?,?,?,?,?,?,?,?)').bind(sid,b.type||'XRD',b.date||'',b.file_name||'',b.drive_link||'',b.instrument||'',b.params||'',b.key_results||'',b.notes||'').run();
      return json(await db.prepare('SELECT * FROM characs WHERE id = ?').bind(r.meta.last_row_id).first(), 201);
    }
    if (path.match(/^\/characs\/\d+$/) && method === 'PUT') {
      const id = path.split('/')[2]; const b = await request.json();
      const fs = Object.keys(b).filter(k=>!['id','sample_id','created_at'].includes(k));
      if (!fs.length) return err('No fields');
      await db.prepare(`UPDATE characs SET ${fs.map(k=>k+' = ?').join(', ')} WHERE id = ?`).bind(...fs.map(k=>b[k]),id).run();
      return json(await db.prepare('SELECT * FROM characs WHERE id = ?').bind(id).first());
    }
    if (path.match(/^\/characs\/\d+$/) && method === 'DELETE') { await db.prepare('DELETE FROM characs WHERE id = ?').bind(path.split('/')[2]).run(); return json({ok:true}); }

    // ── INBOX ──
    if (path === '/inbox' && method === 'GET') return json((await db.prepare('SELECT * FROM inbox ORDER BY sort_order ASC, added_at DESC').all()).results);
    if (path === '/inbox' && method === 'POST') {
      const b = await request.json();
      const r = await db.prepare('INSERT INTO inbox (file_name,file_size,file_type,last_modified,status,ai_suggestion,assigned_sample_id,assigned_char_type,user_notes,drive_link) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(b.file_name||'',b.file_size||0,b.file_type||'',b.last_modified||'',b.status||'pending',b.ai_suggestion||null,b.assigned_sample_id||null,b.assigned_char_type||'',b.user_notes||'',b.drive_link||'').run();
      return json(await db.prepare('SELECT * FROM inbox WHERE id = ?').bind(r.meta.last_row_id).first(), 201);
    }
    if (path.match(/^\/inbox\/\d+$/) && method === 'PUT') {
      const id = path.split('/')[2]; const b = await request.json();
      const fs = Object.keys(b).filter(k=>!['id','created_at','added_at'].includes(k));
      if (!fs.length) return err('No fields');
      await db.prepare(`UPDATE inbox SET ${fs.map(k=>k+' = ?').join(', ')} WHERE id = ?`).bind(...fs.map(k=>b[k]),id).run();
      return json(await db.prepare('SELECT * FROM inbox WHERE id = ?').bind(id).first());
    }
    if (path.match(/^\/inbox\/\d+$/) && method === 'DELETE') { await db.prepare('DELETE FROM inbox WHERE id = ?').bind(path.split('/')[2]).run(); return json({ok:true}); }
    if (path === '/inbox/assigned' && method === 'DELETE') { await db.prepare("DELETE FROM inbox WHERE status = 'assigned'").run(); return json({ok:true}); }
    if (path === '/inbox/batch-assign' && method === 'POST') {
      const { items } = await request.json();
      for (const item of (items||[])) await db.prepare("UPDATE inbox SET status = 'assigned', assigned_sample_id = ?, assigned_char_type = ? WHERE id = ?").bind(item.sample_id, item.char_type, item.id).run();
      return json({ ok: true, count: (items||[]).length });
    }
    if (path === '/inbox/reorder' && method === 'POST') {
      const { order } = await request.json();
      for (let i = 0; i < (order||[]).length; i++) await db.prepare('UPDATE inbox SET sort_order = ? WHERE id = ?').bind(i, order[i]).run();
      return json({ ok: true });
    }

    // ── TEMPLATES ──
    if (path === '/templates' && method === 'GET') return json((await db.prepare('SELECT * FROM templates ORDER BY created_at DESC').all()).results.map(parseSteps));
    if (path === '/templates' && method === 'POST') {
      const b = await request.json(); const steps = typeof b.steps === 'string' ? b.steps : JSON.stringify(b.steps || []);
      const r = await db.prepare('INSERT INTO templates (name,composition,initial_state,steps) VALUES (?,?,?,?)').bind(b.name||'',b.composition||'',b.initial_state||'',steps).run();
      return json(parseSteps(await db.prepare('SELECT * FROM templates WHERE id = ?').bind(r.meta.last_row_id).first()), 201);
    }
    if (path.match(/^\/templates\/\d+$/) && method === 'DELETE') { await db.prepare('DELETE FROM templates WHERE id = ?').bind(path.split('/')[2]).run(); return json({ok:true}); }

    // ── SETTINGS ──
    if (path === '/settings' && method === 'GET') {
      const rows = (await db.prepare('SELECT * FROM settings').all()).results;
      const obj = {}; for (const r of rows) obj[r.key] = r.value;
      return json(obj);
    }
    if (path === '/settings' && (method === 'POST' || method === 'PUT')) {
      if (!isAdmin(request, env)) return err('Unauthorized', 403);
      const b = await request.json();
      await db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(b.key, b.value || '').run();
      return json({ ok: true });
    }

    // ── ANALYSES ──
    if (path === '/analyses' && method === 'GET') return json((await db.prepare('SELECT * FROM analyses ORDER BY updated_at DESC').all()).results.map(parseRelated));
    if (path === '/analyses' && method === 'POST') {
      const b = await request.json();
      const relIds = typeof b.related_sample_ids === 'string' ? b.related_sample_ids : JSON.stringify(b.related_sample_ids || []);
      const r = await db.prepare('INSERT INTO analyses (title,type,content,related_sample_ids,file_name,drive_link,image_description) VALUES (?,?,?,?,?,?,?)').bind(b.title||'',b.type||'note',b.content||'',relIds,b.file_name||'',b.drive_link||'',b.image_description||'').run();
      return json(parseRelated(await db.prepare('SELECT * FROM analyses WHERE id = ?').bind(r.meta.last_row_id).first()), 201);
    }
    if (path.match(/^\/analyses\/\d+$/) && method === 'PUT') {
      const id = path.split('/')[2]; const b = await request.json();
      if (b.related_sample_ids && typeof b.related_sample_ids !== 'string') b.related_sample_ids = JSON.stringify(b.related_sample_ids);
      const fs = Object.keys(b).filter(k => !['id','created_at'].includes(k));
      if (!fs.length) return err('No fields');
      await db.prepare(`UPDATE analyses SET ${fs.map(k=>k+' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...fs.map(k=>b[k]),id).run();
      return json(parseRelated(await db.prepare('SELECT * FROM analyses WHERE id = ?').bind(id).first()));
    }
    if (path.match(/^\/analyses\/\d+$/) && method === 'DELETE') {
      await db.prepare('DELETE FROM analyses WHERE id = ?').bind(path.split('/')[2]).run(); return json({ok:true});
    }

    // ── SEARCH ──
    if (path === '/search' && method === 'GET') {
      const q = '%' + (url.searchParams.get('q') || '') + '%';
      const samples = (await db.prepare("SELECT id, sample_id, composition, notes, group_name, 'sample' as _type FROM samples WHERE sample_id LIKE ? OR composition LIKE ? OR notes LIKE ? LIMIT 15").bind(q,q,q).all()).results;
      const characs = (await db.prepare("SELECT c.id, c.sample_id, c.type, c.file_name, c.key_results, 'charac' as _type FROM characs c WHERE c.file_name LIKE ? OR c.key_results LIKE ? OR c.type LIKE ? LIMIT 10").bind(q,q,q).all()).results;
      const files = (await db.prepare("SELECT id, file_name, user_notes, status, 'inbox' as _type FROM inbox WHERE file_name LIKE ? OR user_notes LIKE ? LIMIT 10").bind(q,q).all()).results;
      const analyses = (await db.prepare("SELECT id, title, type, content, 'analysis' as _type FROM analyses WHERE title LIKE ? OR content LIKE ? LIMIT 10").bind(q,q).all()).results;
      return json([...samples, ...characs, ...files, ...analyses]);
    }

    // ── EXPORT / IMPORT ──
    if (path === '/export' && method === 'GET') {
      const [s,c,i,t,st,a] = await Promise.all([db.prepare('SELECT * FROM samples').all(),db.prepare('SELECT * FROM characs').all(),db.prepare('SELECT * FROM inbox').all(),db.prepare('SELECT * FROM templates').all(),db.prepare('SELECT * FROM settings').all(),db.prepare('SELECT * FROM analyses').all()]);
      return json({ samples:s.results, characs:c.results, inbox:i.results, templates:t.results, settings:st.results, analyses:a.results, exportDate:new Date().toISOString() });
    }
    if (path === '/import' && method === 'POST') {
      if (!isAdmin(request, env)) return err('Unauthorized', 403);
      const d = await request.json();
      await db.exec('DELETE FROM characs; DELETE FROM samples; DELETE FROM inbox; DELETE FROM templates; DELETE FROM analyses;');
      for (const s of (d.samples||[])) { const steps = typeof s.steps==='string'?s.steps:JSON.stringify(s.steps||[]); await db.prepare('INSERT INTO samples (sample_id,composition,initial_state,created_date,steps,notes,group_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(s.sample_id,s.composition,s.initial_state,s.created_date,steps,s.notes,s.group_name||'',s.created_at,s.updated_at).run(); }
      for (const c of (d.characs||[])) await db.prepare('INSERT INTO characs (sample_id,type,date,file_name,drive_link,instrument,params,key_results,notes) VALUES (?,?,?,?,?,?,?,?,?)').bind(c.sample_id,c.type,c.date,c.file_name,c.drive_link,c.instrument,c.params,c.key_results,c.notes).run();
      for (const t of (d.templates||[])) { const steps = typeof t.steps==='string'?t.steps:JSON.stringify(t.steps||[]); await db.prepare('INSERT INTO templates (name,composition,initial_state,steps) VALUES (?,?,?,?)').bind(t.name,t.composition,t.initial_state,steps).run(); }
      for (const a of (d.analyses||[])) { const relIds = typeof a.related_sample_ids==='string'?a.related_sample_ids:JSON.stringify(a.related_sample_ids||[]); await db.prepare('INSERT INTO analyses (title,type,content,related_sample_ids,file_name,drive_link,image_description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(a.title,a.type,a.content,relIds,a.file_name,a.drive_link,a.image_description||'',a.created_at,a.updated_at).run(); }
      return json({ ok: true });
    }

    // ── UPLOAD (file → R2 + create charac) ──
    if (path === '/upload' && method === 'POST') {
      // 没配 R2 时跳过文件上传，直接创建 charac 记录（无文件缓冲）
      const formData = await request.formData();
      const file = formData.get('file');
      const sampleId = formData.get('sample_id');
      const charType = formData.get('char_type') || 'Other';
      const fileName = formData.get('file_name') || (file ? file.name : 'unknown');
      const date = formData.get('date') || new Date().toISOString().slice(0, 10);
      const notes = formData.get('notes') || '';

      if (!sampleId) return err('sample_id required');

      let r2Key = '';
      let linkStatus = 'missing';
      if (env.R2 && file && file.size > 0) {
        const sample = await db.prepare('SELECT sample_id FROM samples WHERE id = ?').bind(sampleId).first();
        const prefix = sample ? sample.sample_id : `s${sampleId}`;
        r2Key = `${prefix}/${charType}/${Date.now()}_${fileName}`;
        await env.R2.put(r2Key, file.stream(), {
          httpMetadata: { contentType: file.type || 'application/octet-stream' },
          customMetadata: { originalName: fileName, sampleId: String(sampleId), charType },
        });
        linkStatus = 'r2_pending';
      }

      const r = await db.prepare('INSERT INTO characs (sample_id,type,date,file_name,r2_key,link_status,notes) VALUES (?,?,?,?,?,?,?)')
        .bind(sampleId, charType, date, fileName, r2Key, linkStatus, notes).run();
      const charac = await db.prepare('SELECT * FROM characs WHERE id = ?').bind(r.meta.last_row_id).first();
      return json(charac, 201);
    }

    // ── SYNC ──
    if (path === '/sync/run' && method === 'POST') {
      if (!isAdmin(request, env)) return err('Unauthorized', 403);
      if (!env.GD_SERVICE_KEY || !env.GD_ROOT_FOLDER_ID) return err('Sync not configured: missing secrets', 400);
      const result = await runSync(db, env, 'manual');
      return json(result);
    }
    if (path === '/sync/status' && method === 'GET') {
      const last = await db.prepare('SELECT * FROM sync_log ORDER BY id DESC LIMIT 5').all();
      return json(last.results || []);
    }

    // ── SYNC SNAPSHOT ──
    if (path === '/sync/snapshot' && method === 'GET') {
      if (!isAdmin(request, env)) return err('Unauthorized', 403);
      const samples = (await db.prepare('SELECT * FROM samples ORDER BY group_name, sample_id').all()).results.map(parseSteps);
      const characs = (await db.prepare('SELECT * FROM characs ORDER BY sample_id, type').all()).results;
      const structure = {};
      for (const s of samples) {
        const group = s.group_name || '未分组';
        if (!structure[group]) structure[group] = {};
        const steps = (s.steps || []).map(st => [st.peak_temp && st.peak_temp + 'C', st.hold_time, st.cooling].filter(Boolean).join('-')).join('_');
        const folderName = `${s.sample_id}_${(s.composition||'').replace(/[^a-zA-Z0-9]/g,'')}${steps ? '_' + steps : ''}`;
        const sCharacs = characs.filter(c => c.sample_id === s.id);
        const types = {};
        for (const c of sCharacs) { if (!types[c.type]) types[c.type] = []; types[c.type].push({ file_name: c.file_name, drive_link: c.drive_link, link_status: c.link_status }); }
        structure[group][folderName] = { sample: s, charTypes: types };
      }
      return json({ structure, backup: { samples, characs, exportDate: new Date().toISOString() } });
    }

    return err('Not found', 404);
  } catch (e) { console.error('API error:', e); return err(e.message, 500); }
}

// ── Cron handler (for Cloudflare Workers scheduled events) ──
export default {
  async scheduled(event, env, ctx) {
    const db = env.DB;
    if (!db || !env.GD_SERVICE_KEY || !env.GD_ROOT_FOLDER_ID) return;
    await initDB(db);
    ctx.waitUntil(runSync(db, env, 'cron'));
  },
  async fetch(request, env, ctx) {
    return onRequest({ request, env, params: { path: [] } });
  },
};
