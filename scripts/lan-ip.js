#!/usr/bin/env node
'use strict';
/**
 * 自动把本机局域网 IP 写进小程序的默认服务端地址。
 *
 * 用法：
 *   npm run lan-ip                  # 自动挑选当前局域网 IPv4
 *   npm run lan-ip -- 192.168.1.5   # 手动指定 IP
 *   npm run lan-ip -- --port 3443   # 指定端口（默认 3000）
 *
 * 换 Wi-Fi、路由器重新分配 IP 后跑一次，再重新编译小程序即可。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const CONFIG_FILE = path.join(__dirname, '..', 'miniprogram', 'utils', 'config.js');
const DEFAULT_PORT = 3000;

const VIRTUAL_NAME = /(vmware|virtualbox|vbox|vethernet|hyper-?v|docker|wsl|loopback|meta|tailscale|zerotier|openvpn|wireguard|clash|v2ray|sing-box|tap|tun|vpn|bluetooth|本地连接\s*\*)/i;
const LIKELY_LAN = /(wlan|wi-?fi|wireless|ethernet|无线|以太网)/i;

function isPrivate(ip) {
  if (/^10\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  const m = /^172\.(\d+)\./.exec(ip);
  return !!(m && Number(m[1]) >= 16 && Number(m[1]) <= 31);
}

function scoreOf(name, ip) {
  let score = 0;
  if (LIKELY_LAN.test(name)) score += 20;
  if (VIRTUAL_NAME.test(name)) score -= 100;
  if (/^192\.168\.137\./.test(ip)) score -= 40; // Windows 移动热点
  if (/^198\.(18|19)\./.test(ip)) score -= 100; // 代理 / 测试网段
  if (/^10\.0\.2\./.test(ip)) score -= 60; // VirtualBox NAT
  if (/^192\.168\.56\./.test(ip)) score -= 60; // VirtualBox host-only
  return score;
}

function parseArgs(argv) {
  const args = argv.slice();
  let port = DEFAULT_PORT;
  const portIndex = args.indexOf('--port');
  if (portIndex >= 0) {
    const value = Number(args[portIndex + 1]);
    if (value >= 1 && value <= 65535) port = value;
    args.splice(portIndex, 2);
  }
  const portEq = args.find((a) => a.startsWith('--port='));
  if (portEq) {
    const value = Number(portEq.split('=')[1]);
    if (value >= 1 && value <= 65535) port = value;
  }
  const manual = args.find((a) => /^\d{1,3}(\.\d{1,3}){3}$/.test(a)) || '';
  return { port, manual };
}

function pickLanIp() {
  const candidates = [];
  Object.keys(os.networkInterfaces()).forEach((name) => {
    (os.networkInterfaces()[name] || []).forEach((net) => {
      if (!net || net.internal) return;
      const isV4 = net.family === 'IPv4' || net.family === 4;
      if (!isV4 || !isPrivate(net.address)) return;
      candidates.push({ name, ip: net.address, score: scoreOf(name, net.address) });
    });
  });
  candidates.sort((a, b) => b.score - a.score || a.ip.localeCompare(b.ip));
  return { best: candidates[0] || null, candidates };
}

function main() {
  const { port, manual } = parseArgs(process.argv.slice(2));
  const picked = pickLanIp();

  let ip = manual;
  if (!ip) {
    if (!picked.best) {
      console.error('没有找到可用的局域网 IPv4。');
      console.error('请确认已连接 Wi-Fi / 网线，或手动指定：npm run lan-ip -- 192.168.1.5');
      process.exit(1);
    }
    ip = picked.best.ip;
  }

  const url = `http://${ip}:${port}`;
  const source = fs.readFileSync(CONFIG_FILE, 'utf8');
  const lineRe = /const DEFAULT_BASE_URL = '[^']*';/;
  if (!lineRe.test(source)) {
    console.error('没有在 miniprogram/utils/config.js 里找到 DEFAULT_BASE_URL，可能文件结构变了。');
    process.exit(1);
  }
  const next = source.replace(lineRe, `const DEFAULT_BASE_URL = '${url}';`);

  if (!manual && picked.best) {
    console.log(`局域网 IP：${picked.best.ip}（${picked.best.name}）`);
    if (picked.candidates.length > 1) {
      const others = picked.candidates.slice(1).map((c) => `${c.ip}（${c.name}）`).join('、');
      console.log(`其他候选：${others}`);
    }
  }

  if (source === next) {
    console.log(`已经是最新地址：${url}，无需改动。`);
  } else {
    fs.writeFileSync(CONFIG_FILE, next);
    console.log(`已写入 miniprogram/utils/config.js：${url}`);
  }
  console.log('重新编译小程序即可使用；手机和电脑需要连在同一个 Wi-Fi。');
}

main();
