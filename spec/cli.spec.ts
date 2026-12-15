import { describe, expect, it } from 'vitest';
import { readBuildId, runCli } from '../src/cli.js';

async function run(args: string[]) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await runCli(args, {
    stdout: message => stdout.push(message),
    stderr: message => stderr.push(message),
  });
  return { code, stdout, stderr };
}

function note(name: string, descriptor: number[], type = 3): Uint8Array {
  const nameBytes = new TextEncoder().encode(`${name}\0`);
  const paddedNameSize = Math.ceil(nameBytes.length / 4) * 4;
  const data = new Uint8Array(12 + paddedNameSize + descriptor.length);
  const view = new DataView(data.buffer);
  view.setUint32(0, nameBytes.length, true);
  view.setUint32(4, descriptor.length, true);
  view.setUint32(8, type, true);
  data.set(nameBytes, 12);
  data.set(descriptor, 12 + paddedNameSize);
  return data;
}

describe('runCli', () => {
  it('prints the build ID of an ELF file', async () => {
    const { code, stdout, stderr } = await run(['./spec/hello.elf']);
    expect(code).toBe(0);
    expect(stdout).toEqual(['85fe216fc7dd441f04c237310a56081fbf23c082']);
    expect(stderr).toEqual([]);
  });

  it('prints usage when no path is given', async () => {
    const { code, stdout, stderr } = await run([]);
    expect(code).toBe(1);
    expect(stdout).toEqual([]);
    expect(stderr).toEqual(['Usage: elfy <path-to-elf-file>']);
  });

  it('reports a file that cannot be opened', async () => {
    const { code, stderr } = await run(['./spec/does-not-exist.elf']);
    expect(code).toBe(1);
    expect(stderr).toHaveLength(1);
    expect(stderr[0]).toMatch(/^Could not open \.\/spec\/does-not-exist\.elf: .*ENOENT/);
  });

  it('reports a file without a build ID section', async () => {
    const { code, stderr } = await run(['./package.json']);
    expect(code).toBe(1);
    expect(stderr).toEqual(['Could not find .note.gnu.build-id section']);
  });
});

describe('readBuildId', () => {
  it('reads a 20-byte build ID', () => {
    const id = Array.from({ length: 20 }, (_, i) => i);
    expect(readBuildId(note('GNU', id))).toBe('000102030405060708090a0b0c0d0e0f10111213');
  });

  it('reads a build ID of another length', () => {
    expect(readBuildId(note('GNU', [0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04]))).toBe('deadbeef01020304');
  });

  it('pads the name to four bytes before the descriptor', () => {
    expect(readBuildId(note('GNU_X', [0xab, 0xcd]))).toBe('abcd');
  });

  it('returns undefined for a note that is not NT_GNU_BUILD_ID', () => {
    expect(readBuildId(note('GNU', [0, 0, 0, 0, 3, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0], 1))).toBeUndefined();
  });

  it('returns undefined for a truncated note', () => {
    expect(readBuildId(note('GNU', [1, 2, 3, 4]).slice(0, 18))).toBeUndefined();
    expect(readBuildId(new Uint8Array(4))).toBeUndefined();
  });
});
