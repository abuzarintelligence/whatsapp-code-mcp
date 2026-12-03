import { spawnSync } from 'node:child_process';

/** Copy text to the system clipboard (UTF-8 safe). Returns true on success. */
export function copyToClipboard(text) {
  const s = String(text);
  try {
    if (process.platform === 'win32') {
      const b64 = Buffer.from(s, 'utf8').toString('base64');
      const cmd = `Set-Clipboard -Value ([System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}')))`;
      return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 10000 }).status === 0;
    }
    const tools = process.platform === 'darwin' ? [['pbcopy', []]] : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]];
    for (const [bin, args] of tools) if (spawnSync(bin, args, { input: s, timeout: 5000 }).status === 0) return true;
  } catch { /* */ }
  return false;
}
