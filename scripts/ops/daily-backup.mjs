import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPrivate, ensureDirectory, writePrivateFile } from './private-files.mjs';

// One unattended run: a new backup and, only if it succeeded, removal of old
// ones. Every run leaves a line in a private log; a failure also shows a Windows
// notification. Nothing schedules it: see docs/BACKUP_POLICY.md.
const args = process.argv.slice(2);
const folder = join(homedir(), '.dnd-rnr');
const log = args.find(argument => argument.startsWith('--log='))?.slice(6) || join(folder, 'kopie.log');
const script = name => fileURLToPath(new URL(name, import.meta.url));

function run(name, ...extra) {
  const result = spawnSync(process.execPath, [script(name), ...args, ...extra], { encoding: 'utf8', windowsHide: true, timeout: 10 * 60 * 1000 });
  if (result.status === 0) return;
  const reason = result.error?.message ?? result.stderr.split('\n').filter(line => /Error|kopi|Kopi/.test(line) && !/^\s+at /.test(line)).at(-1) ?? '';
  throw new Error(`${name}: ${reason.trim().slice(0, 300) || `kod ${result.status}`}`);
}

function record(line) {
  if (!existsSync(log)) { ensureDirectory(folder); writePrivateFile(log, ''); }
  assertPrivate(log);
  const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean).slice(-364);
  writeFileSync(log, [...lines, `${new Date().toISOString()} ${line}`].join('\n') + '\n');
}

function notify() {
  if (process.platform !== 'win32' || args.includes('--bez-powiadomienia')) return;
  const command = `$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
$text.Item(0).AppendChild($xml.CreateTextNode('DnD RnR: kopia danych nie powiodła się')) | Out-Null
$text.Item(1).AppendChild($xml.CreateTextNode('Szczegóły: plik kopie.log w katalogu .dnd-rnr')) | Out-Null
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { windowsHide: true, timeout: 30_000 });
}

try {
  run('backup-firestore.mjs');
  run('backup-retention.mjs', '--usun');
  record('OK');
} catch (error) {
  process.exitCode = 1;
  console.error(error.message);
  notify();
  record(`BŁĄD ${error.message}`);
}
