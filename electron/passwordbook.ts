/**
 * 加密密码本 — 复刻 ArcZip PasswordBookManager / SecureValueStore。
 * 密码以 AES-256-GCM 加密后落到 userData 的独立文件,密钥由本机标识派生,
 * 不以明文存放在压缩包路径旁的缓存里。按 basename(压缩包) 或完整路径匹配。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface PasswordEntry {
  /** 完整路径或文件名(用于匹配) */
  key: string;
  /** 显示名(压缩包文件名) */
  label: string;
  /** 密码明文(仅 IPC 返回给渲染层用于解压;存储时加密) */
  password: string;
  /** 保存时间 ISO */
  savedAt: string;
}

interface StoredEntry { key: string; label: string; savedAt: string; iv: string; tag: string; data: string }

const ALGO = 'aes-256-gcm';
const file = () => path.join(appUserData(), 'tongzip-passwordbook.json');

/** 由注入的 userData 目录决定存储位置(避免模块直接依赖 app) */
let userDataDir = '';
export function initPasswordBook(dir: string): void { userDataDir = dir; }
function appUserData(): string { return userDataDir || path.join(os.tmpdir(), 'tongzip-pwbook-fallback'); }

/** 机器绑定密钥:hostname + username + 固定应用盐 → scrypt 派生 32 字节 */
function machineKey(): Buffer {
  const seed = `${os.hostname()}|${os.userInfo().username}|tongzip-passwordbook-v1`;
  return crypto.scryptSync(seed, 'tongzip-pwbook-salt-v1', 32);
}

function load(): StoredEntry[] {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as StoredEntry[];
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
}

function save(entries: StoredEntry[]): void {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(entries, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function encrypt(plain: string): { iv: string; tag: string; data: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, machineKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function decrypt(e: StoredEntry): string {
  const decipher = crypto.createDecipheriv(ALGO, machineKey(), Buffer.from(e.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(e.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(e.data, 'base64')), decipher.final()]).toString('utf8');
}

/** 列出全部密码条目(解密) */
export function listEntries(): PasswordEntry[] {
  return load().map((e) => ({ key: e.key, label: e.label, savedAt: e.savedAt, password: decrypt(e) }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

const normKey = (s: string) => s.trim().replace(/\\/g, '/').toLowerCase();

function matchWildcard(pattern: string, target: string): boolean {
  if (!pattern.includes('*')) return false;
  const re = new RegExp('^' + pattern.split('*').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
  return re.test(target);
}

/** 按完整路径、文件名或通配符查找密码(兼容 Windows 正反斜杠与大小写) */
export function findPassword(archive: string): string | undefined {
  const full = normKey(archive);
  const name = path.basename(archive.replace(/\\/g, '/')).toLowerCase();
  const all = load();
  for (const e of all) {
    if (normKey(e.key) === full) return decrypt(e);
  }
  for (const e of all) {
    const k = normKey(e.key);
    const l = normKey(e.label);
    if (k === name || l === name) return decrypt(e);
  }
  for (const e of all) {
    const k = e.key.trim();
    if (matchWildcard(k, name) || matchWildcard(k, archive.replace(/\\/g, '/'))) return decrypt(e);
  }
  return undefined;
}

/** 保存(同归一化 key 覆盖) */
export function putEntry(key: string, label: string, password: string): void {
  const nk = normKey(key);
  const entries = load().filter((e) => normKey(e.key) !== nk);
  const enc = encrypt(password);
  entries.push({ key, label, savedAt: new Date().toISOString(), ...enc });
  save(entries);
}

/** 删除 */
export function removeEntry(key: string): void {
  const nk = normKey(key);
  save(load().filter((e) => normKey(e.key) !== nk));
}

/** 清空 */
export function clearEntries(): void { save([]); }
