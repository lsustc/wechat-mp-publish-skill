// check-cli-contract.mjs — 零依赖第三方 CLI 能力契约巡检（Node 18+）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const bin = process.argv[2] || 'douyin-open-cli';
const requiredCommands = (process.argv[3] || 'auth,video,user,self')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function run(args) {
  return execFileSync(bin, args, { encoding: 'utf8', timeout: 10000 }).trim();
}

try {
  const version = run(['--version']);
  const helpText = run(['--help']);
  const missing = requiredCommands.filter((cmd) => {
    const escaped = cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'm').test(helpText);
  });
  const report = {
    checkedAt: new Date().toISOString(),
    bin,
    version,
    requiredCommands,
    missing,
    ok: missing.length === 0
  };
  fs.writeFileSync('capability-snapshot.json', JSON.stringify(report, null, 2));
  if (!report.ok) {
    console.error(`[FAIL] ${bin} (${version}) 缺失关键命令: ${missing.join(', ')}`);
    process.exit(2);
  }
  console.log(`[PASS] ${bin} (${version}) 契约校验通过`);
} catch (err) {
  console.error(`[ERROR] 无法执行 ${bin}: ${err.message}`);
  process.exit(1);
}
