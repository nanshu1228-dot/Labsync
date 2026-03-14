#!/usr/bin/env node
// Steel Lab — 交互式初始化脚本
// Usage: npm run setup

import { execSync } from 'child_process';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { createInterface } from 'readline';

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(r => rl.question(q, r));

function run(cmd, opts = {}) {
  try {
    return execSync(cmd, { encoding: 'utf-8', stdio: opts.silent ? 'pipe' : 'inherit', ...opts }).trim();
  } catch (e) {
    if (opts.ignoreError) return '';
    throw e;
  }
}

function runCapture(cmd) {
  try { return execSync(cmd, { encoding: 'utf-8', stdio: 'pipe' }).trim(); }
  catch { return ''; }
}

console.log(`
╔════════════════════════════════════════╗
║       🧪 Steel Lab Setup v6.0        ║
║    实验数据管理平台 — 初始化向导       ║
╚════════════════════════════════════════╝
`);

async function main() {
  // ── 0. 检查 wrangler ──
  const wranglerVersion = runCapture('npx wrangler --version');
  if (!wranglerVersion) {
    console.log('⚠️  未检测到 wrangler，正在安装...');
    run('npm install -g wrangler');
  }
  console.log('✓ Wrangler ready');

  // 检查登录状态
  const whoami = runCapture('npx wrangler whoami');
  if (!whoami || whoami.includes('not authenticated')) {
    console.log('\n请先登录 Cloudflare：');
    run('npx wrangler login');
  }
  console.log('✓ Cloudflare 已登录\n');

  // ── 1. 创建 D1 数据库 ──
  console.log('━━━ Step 1: D1 数据库 ━━━');
  const dbName = (await ask('数据库名称 [steellab-db]: ')).trim() || 'steellab-db';

  let dbId = '';
  const existingDb = runCapture(`npx wrangler d1 list`);
  if (existingDb.includes(dbName)) {
    console.log(`数据库 "${dbName}" 已存在，跳过创建。`);
    // 尝试从输出中提取 ID
    const lines = existingDb.split('\n');
    for (const line of lines) {
      if (line.includes(dbName)) {
        const match = line.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/);
        if (match) dbId = match[1];
        break;
      }
    }
  }

  if (!dbId) {
    console.log(`正在创建 D1 数据库 "${dbName}"...`);
    const output = runCapture(`npx wrangler d1 create ${dbName}`);
    const match = output.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/);
    if (match) {
      dbId = match[1];
    } else {
      console.log('⚠️  无法自动获取 database_id，请从 Cloudflare Dashboard 复制：');
      dbId = (await ask('database_id: ')).trim();
    }
  }
  console.log(`✓ D1 database_id: ${dbId}\n`);

  // 更新 wrangler.toml
  let toml = readFileSync('wrangler.toml', 'utf-8');
  toml = toml.replace('YOUR_D1_DATABASE_ID', dbId);
  writeFileSync('wrangler.toml', toml);
  console.log('✓ wrangler.toml 已更新\n');

  // 初始化表结构
  console.log('正在初始化数据库表结构...');
  run(`npx wrangler d1 execute ${dbName} --remote --file=schema.sql`, { ignoreError: true });
  console.log('✓ 数据库表结构已初始化\n');

  // ── 2. R2 Bucket（可选） ──
  console.log('━━━ Step 2: R2 文件缓冲（可选） ━━━');
  const wantR2 = (await ask('是否创建 R2 bucket 用于文件上传缓冲？[y/N]: ')).trim().toLowerCase();
  if (wantR2 === 'y' || wantR2 === 'yes') {
    const bucketName = (await ask('Bucket 名称 [steellab-files]: ')).trim() || 'steellab-files';
    run(`npx wrangler r2 bucket create ${bucketName}`, { ignoreError: true });
    // 取消注释 wrangler.toml 中的 R2 绑定
    toml = readFileSync('wrangler.toml', 'utf-8');
    toml = toml.replace('# [[r2_buckets]]', '[[r2_buckets]]');
    toml = toml.replace('# binding = "R2"', 'binding = "R2"');
    toml = toml.replace('# bucket_name = "steellab-files"', `bucket_name = "${bucketName}"`);
    writeFileSync('wrangler.toml', toml);
    console.log(`✓ R2 bucket "${bucketName}" 已创建并绑定\n`);
  } else {
    console.log('跳过（文件上传功能将不可用，但其他功能正常）\n');
  }

  // ── 3. Google Drive 同步（可选） ──
  console.log('━━━ Step 3: Google Drive 同步（可选） ━━━');
  const wantDrive = (await ask('是否配置 Google Drive 同步？[y/N]: ')).trim().toLowerCase();
  if (wantDrive === 'y' || wantDrive === 'yes') {
    console.log(`
配置步骤：
1. 前往 https://console.cloud.google.com/iam-admin/serviceaccounts
2. 创建 Service Account，生成 JSON Key
3. 在 Google Drive 中创建一个文件夹，右键 → 共享 → 添加 Service Account 邮箱
4. 复制文件夹 URL 最后的 ID
`);
    const keyPath = (await ask('Service Account JSON key 文件路径（回车跳过）: ')).trim();
    if (keyPath && existsSync(keyPath)) {
      const keyContent = readFileSync(keyPath, 'utf-8');
      // wrangler secret put 需要通过 stdin
      console.log('正在设置 GD_SERVICE_KEY...');
      try {
        execSync('npx wrangler pages secret put GD_SERVICE_KEY --project-name=steellab', {
          input: keyContent, encoding: 'utf-8', stdio: ['pipe', 'inherit', 'inherit'],
        });
      } catch {
        console.log('⚠️  设置失败，请稍后手动运行: npx wrangler pages secret put GD_SERVICE_KEY --project-name=steellab');
      }
    }
    const folderId = (await ask('Drive 文件夹 ID（回车跳过）: ')).trim();
    if (folderId) {
      try {
        execSync('npx wrangler pages secret put GD_ROOT_FOLDER_ID --project-name=steellab', {
          input: folderId, encoding: 'utf-8', stdio: ['pipe', 'inherit', 'inherit'],
        });
      } catch {
        console.log('⚠️  设置失败，请稍后手动运行: npx wrangler pages secret put GD_ROOT_FOLDER_ID --project-name=steellab');
      }
    }
    console.log('✓ Drive 配置完成\n');
  } else {
    console.log('跳过（同步功能将不可用，但其他功能正常）\n');
  }

  // ── 4. 邮件通知（可选） ──
  console.log('━━━ Step 4: 邮件通知（可选） ━━━');
  const wantEmail = (await ask('是否配置 Resend 邮件通知？[y/N]: ')).trim().toLowerCase();
  if (wantEmail === 'y' || wantEmail === 'yes') {
    const resendKey = (await ask('Resend API Key (re_xxx): ')).trim();
    const notifyEmail = (await ask('通知邮箱: ')).trim();
    if (resendKey) {
      try {
        execSync('npx wrangler pages secret put RESEND_API_KEY --project-name=steellab', {
          input: resendKey, encoding: 'utf-8', stdio: ['pipe', 'inherit', 'inherit'],
        });
      } catch { console.log('⚠️  RESEND_API_KEY 设置失败'); }
    }
    if (notifyEmail) {
      try {
        execSync('npx wrangler pages secret put NOTIFY_EMAIL --project-name=steellab', {
          input: notifyEmail, encoding: 'utf-8', stdio: ['pipe', 'inherit', 'inherit'],
        });
      } catch { console.log('⚠️  NOTIFY_EMAIL 设置失败'); }
    }
    console.log('✓ 邮件通知配置完成\n');
  } else {
    console.log('跳过\n');
  }

  // ── 5. ADMIN_EMAIL（可选） ──
  console.log('━━━ Step 5: 管理员（可选） ━━━');
  const adminEmail = (await ask('管理员邮箱（配合 Cloudflare Access，回车跳过 = 单用户模式）: ')).trim();
  if (adminEmail) {
    try {
      execSync('npx wrangler pages secret put ADMIN_EMAIL --project-name=steellab', {
        input: adminEmail, encoding: 'utf-8', stdio: ['pipe', 'inherit', 'inherit'],
      });
      console.log('✓ ADMIN_EMAIL 已设置\n');
    } catch { console.log('⚠️  ADMIN_EMAIL 设置失败\n'); }
  } else {
    console.log('跳过（单用户模式，无需登录）\n');
  }

  // ── 6. 首次部署 ──
  console.log('━━━ Step 6: 部署 ━━━');
  const wantDeploy = (await ask('是否立即部署？[Y/n]: ')).trim().toLowerCase();
  if (wantDeploy !== 'n' && wantDeploy !== 'no') {
    console.log('正在构建...');
    run('npm run build');
    console.log('正在部署到 Cloudflare Pages...');
    run('npx wrangler pages deploy dist --project-name=steellab');
    console.log('\n✓ 部署完成！');
  }

  // ── 7. Cron Worker 提示 ──
  if (wantDrive === 'y' || wantDrive === 'yes') {
    console.log(`
━━━ 最后一步：部署 Cron Worker（可选） ━━━

如果需要每天自动同步 Drive，请：
  1. 更新 workers/steellab-cron/wrangler.toml 中的 database_id
  2. cd workers/steellab-cron && npx wrangler deploy
`);
    // 自动更新 cron worker 的 database_id
    if (existsSync('workers/steellab-cron/wrangler.toml')) {
      let cronToml = readFileSync('workers/steellab-cron/wrangler.toml', 'utf-8');
      cronToml = cronToml.replace('YOUR_D1_DATABASE_ID', dbId);
      writeFileSync('workers/steellab-cron/wrangler.toml', cronToml);
      console.log('✓ Cron Worker wrangler.toml 已自动更新 database_id');
    }
  }

  console.log(`
╔════════════════════════════════════════╗
║         🎉 Setup 完成！               ║
╚════════════════════════════════════════╝

访问你的 Steel Lab: https://steellab.pages.dev
（或你自己的 Pages 域名）

有问题？查看 README.md 或提 Issue。
`);

  rl.close();
}

main().catch(e => { console.error('Setup error:', e); rl.close(); process.exit(1); });
