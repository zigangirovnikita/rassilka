import { spawn } from 'node:child_process';

const commands = [
  ['backend', 'node', ['backend/server.js']],
  ['frontend', 'pnpm', ['exec', 'vite', '--host', '127.0.0.1']]
];
const children = [];

for (const [name, command, args] of commands) {
  const child = spawn(command, args, { stdio: 'pipe', shell: process.platform === 'win32' });
  children.push(child);
  child.stdout.on('data', chunk => process.stdout.write(`[${name}] ${chunk}`));
  child.stderr.on('data', chunk => process.stderr.write(`[${name}] ${chunk}`));
  child.on('exit', code => {
    if (code) process.exitCode = code;
  });
}

function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
}

process.on('SIGINT', () => {
  shutdown();
  process.exit(130);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(143);
});
