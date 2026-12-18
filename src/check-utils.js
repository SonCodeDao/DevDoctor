import fs from 'node:fs';

export const finding = (id, status, detail, hint = '') => ({ id, status, detail, hint });

export function commandOutput(response) {
  return `${response.stdout || ''}\n${response.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '').trim();
}

export function commandFailure(response) {
  if (response.error?.code === 'ENOENT') return 'Not found on PATH';
  if (response.error?.code === 'ETIMEDOUT') return 'Command timed out';
  if (response.error?.code === 'EACCES') return 'Permission denied when executing command';
  if (response.error) return 'Could not execute command';
  if (response.signal) return `Command terminated by ${response.signal}`;
  if (response.status !== 0) return `Command exited with code ${response.status}`;
  return undefined;
}

export function readTextFile(filename, maximumBytes = 256 * 1024) {
  const stat = fs.statSync(filename, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.size > maximumBytes) throw new Error('Unsupported project file');
  const descriptor = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(descriptor);
    if (!opened.isFile() || opened.size > maximumBytes) throw new Error('Unsupported project file');
    const buffer = Buffer.alloc(maximumBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const bytes = fs.readSync(descriptor, buffer, length, buffer.length - length, null);
      if (!bytes) break;
      length += bytes;
    }
    if (length > maximumBytes) throw new Error('Project file exceeds size limit');
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
  } finally {
    fs.closeSync(descriptor);
  }
}
