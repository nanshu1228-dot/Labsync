// Steel Lab — Cron Worker for R2→Drive upload + Drive↔D1 sync
// Runs every day at 06:00 and 18:00 Beijing time

const DEFAULT_CHAR_TYPES = ['XRD','EBSD','SEM','TEM','STEM','APT','Nanoindentation','DSC','Dilatometry','Tensile','PPTX','PDF','Other'];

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
  await db.exec("CREATE TABLE IF NOT EXISTS sync_log (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT DEFAULT (datetime('now')), finished_at TEXT, status TEXT DEFAULT 'running', new_files INTEGER DEFAULT 0, broken_links INTEGER DEFAULT 0, missing_links INTEGER DEFAULT 0, errors TEXT DEFAULT '', trigger_type TEXT DEFAULT 'cron');");
  try { await db.exec("ALTER TABLE characs ADD COLUMN drive_file_id TEXT DEFAULT '';"); } catch(e) {}
  try { await db.exec("ALTER TABLE characs ADD COLUMN link_status TEXT DEFAULT NULL;"); } catch(e) {}
  try { await db.exec("ALTER TABLE characs ADD COLUMN r2_key TEXT DEFAULT '';"); } catch(e) {}
}

// ── JWT auth ──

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
  const enc = new TextEncoder();
  const hB64 = base64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const pB64 = base64url(enc.encode(JSON.stringify({
    iss: key.client_email, scope: 'https://www.googleapis.com/auth/drive',
    aud: key.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })));
  const sigInput = `${hB64}.${pB64}`;
  const pem = key.private_key.replace(/-----BEGIN PRIVATE KEY-----/g,'').replace(/-----END PRIVATE KEY-----/g,'').replace(/\s/g,'');
  const cryptoKey = await crypto.subtle.importKey('pkcs8', str2ab(atob(pem)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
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

// ── Drive list ──

async function driveList(folderId, token) {
  const files = []; let pageToken = '';
  do {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,modifiedTime)&pageSize=1000${pageToken ? '&pageToken=' + pageToken : ''}`;
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error(`Drive API ${r.status}: ${await r.text()}`);
    const d = await r.json();
    files.push(...(d.files || [])); pageToken = d.nextPageToken || '';
  } while (pageToken);
  return files;
}
async function driveListRecursive(rootId, token) {
  const results = []; const FOLDER = 'application/vnd.google-apps.folder';
  const sampleFolders = await driveList(rootId, token);
  for (const sf of sampleFolders) {
    if (sf.mimeType !== FOLDER) continue;
    const charFolders = await driveList(sf.id, token);
    for (const cf of charFolders) {
      if (cf.mimeType !== FOLDER) continue;
      const files = await driveList(cf.id, token);
      for (const f of files) {
        if (f.mimeType === FOLDER) continue;
        results.push({ fileId: f.id, fileName: f.name, sampleFolder: sf.name, charType: cf.name,
          modifiedTime: f.modifiedTime, driveLink: `https://drive.google.com/file/d/${f.id}/view` });
      }
    }
  }
  return results;
}

// ── Drive upload ──

async function driveFindFolder(name, parentId, token) {
  let q = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  if (parentId) q += ` and '${parentId}' in parents`;
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}`, { headers: { Authorization: 'Bearer ' + token } });
  const d = await r.json(); return d.files?.[0] || null;
}
async function driveMkDir(name, parentId, token) {
  const m = { name, mimeType: 'application/vnd.google-apps.folder' };
  if (parentId) m.parents = [parentId];
  const r = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(m) });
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
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';
  for (let v = 2; v <= 999; v++) {
    const candidate = `${base}_v${v}${ext}`;
    if (!names.has(candidate)) return candidate;
  }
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
  const finalName = await driveDeduplicateName(fileName, cDir.id, token);
  const meta = { name: finalName }; if (cDir.id) meta.parents = [cDir.id];
  const boundary = '----steellab' + Date.now();
  const body = await r2Object.arrayBuffer();
  const multipart = new Uint8Array(await new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: ${r2Object.httpMetadata?.contentType || 'application/octet-stream'}\r\n\r\n`,
    body, `\r\n--${boundary}--`,
  ]).arrayBuffer());
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart });
  const d = await r.json();
  if (!d.id) throw new Error('Drive upload failed: ' + JSON.stringify(d));
  return { driveLink: `https://drive.google.com/file/d/${d.id}/view`, driveFileId: d.id };
}

function parseSampleId(name) { return name.split('_')[0] || name; }
function normalizeCharType(name, charTypes) {
  const lower = name.toLowerCase();
  for (const t of charTypes) { if (t.toLowerCase() === lower) return t; }
  return name;
}

// ── Email ──

async function sendNotification(env, subject, html) {
  if (!env.RESEND_API_KEY || !env.NOTIFY_EMAIL) return;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Steel Lab <onboarding@resend.dev>', to: env.NOTIFY_EMAIL, subject, html }),
    });
  } catch (e) { console.error('Email failed:', e); }
}

// ── Incremental Drive scan ──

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
    } catch (e) { /* skip */ }
  }
  return results;
}

// ── Sync ──

async function runSync(db, env) {
  const charTypes = await getCharTypes(db);
  const logRes = await db.prepare("INSERT INTO sync_log (trigger_type) VALUES ('cron')").run();
  const logId = logRes.meta.last_row_id;
  let newFiles = 0, brokenLinks = 0, missingLinks = 0, r2Uploaded = 0;
  const errors = [];

  try {
    const token = await getAccessToken(env.GD_SERVICE_KEY);
    const rootId = env.GD_ROOT_FOLDER_ID;

    // Step 1: R2 → Drive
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

    // Step 2: Drive → DB（增量：只查上次同步后的新文件）
    const lastSync = await db.prepare("SELECT finished_at FROM sync_log WHERE status = 'done' ORDER BY id DESC LIMIT 1").first();
    const since = lastSync?.finished_at || null;
    const driveFiles = await driveListIncremental(rootId, token, since);

    const samples = (await db.prepare('SELECT * FROM samples').all()).results;
    const characs = (await db.prepare('SELECT * FROM characs').all()).results;
    const sampleByName = {}; for (const s of samples) sampleByName[s.sample_id] = s;
    const caracByDriveId = {}; const caracByKey = {};
    for (const c of characs) {
      if (c.drive_file_id) caracByDriveId[c.drive_file_id] = c;
      caracByKey[`${c.sample_id}:${c.type}:${c.file_name}`] = c;
    }
    for (const df of driveFiles) {
      const sid = parseSampleId(df.sampleFolder);
      const sample = sampleByName[sid];
      if (!sample) { errors.push(`Unknown: ${df.sampleFolder} → ${sid}`); continue; }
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

    // Step 3: 跳过断链检测（Cron增量模式没有全量数据，断链检测由手动同步处理）

    await db.prepare("UPDATE sync_log SET finished_at = datetime('now'), status = 'done', new_files = ?, broken_links = ?, missing_links = ?, errors = ? WHERE id = ?")
      .bind(newFiles, brokenLinks, missingLinks, errors.join('\n'), logId).run();

    const siteUrl = env.SITE_URL || '';
    if (newFiles > 0 || brokenLinks > 0 || r2Uploaded > 0 || errors.length > 0) {
      const lines = [];
      if (r2Uploaded) lines.push(`📤 R2→Drive ${r2Uploaded} 个文件`);
      if (newFiles) lines.push(`✅ 新入库 ${newFiles} 个`);
      if (brokenLinks) lines.push(`⚠️ Drive 丢失 ${brokenLinks} 个`);
      if (missingLinks) lines.push(`📎 缺链接 ${missingLinks} 个`);
      if (errors.length) lines.push(`❌ ${errors.length} 个错误<br><small>${errors.slice(0,10).join('<br>')}</small>`);
      if (siteUrl) lines.push(`<br><a href="${siteUrl}">打开 Steel Lab →</a>`);
      await sendNotification(env, `Steel Lab Sync: ↑${r2Uploaded} +${newFiles} ⚠${brokenLinks}`,
        `<div style="font-family:sans-serif;line-height:1.8">${lines.join('<br>')}</div>`);
    }
    console.log(`Sync done: r2↑${r2Uploaded} +${newFiles} broken:${brokenLinks} missing:${missingLinks} errors:${errors.length}`);
  } catch (e) {
    await db.prepare("UPDATE sync_log SET finished_at = datetime('now'), status = 'error', errors = ? WHERE id = ?")
      .bind(e.message || String(e), logId).run();
    await sendNotification(env, '❌ Steel Lab Sync Failed', `<pre>${e.message || e}</pre>`);
    console.error('Sync error:', e);
  }
}

// ── Entry ──

export default {
  async scheduled(event, env, ctx) {
    const db = env.DB;
    if (!db || !env.GD_SERVICE_KEY || !env.GD_ROOT_FOLDER_ID) { console.error('Cron: missing bindings'); return; }
    await initDB(db);
    ctx.waitUntil(runSync(db, env));
  },
  async fetch(request, env) {
    if (request.method === 'POST') {
      const db = env.DB;
      if (!db || !env.GD_SERVICE_KEY || !env.GD_ROOT_FOLDER_ID) return new Response('Missing config', { status: 500 });
      await initDB(db);
      await runSync(db, env);
      return new Response('Sync triggered', { status: 200 });
    }
    return new Response('Steel Lab Cron Worker. POST to trigger sync.', { status: 200 });
  },
};
