import { FileHandle, open } from 'node:fs/promises';
import { DataSource } from './data-source.js';
import { ElfFile } from './elf.js';

export type CliIo = {
  stdout?: (message: string) => void;
  stderr?: (message: string) => void;
};

const noteHeaderSize = 12;
const NT_GNU_BUILD_ID = 3;

/**
 * Returns the build ID in a `.note.gnu.build-id` section as hex, or undefined if the note is malformed
 * or is not an NT_GNU_BUILD_ID note.
 * The note's name and descriptor sizes come from its header, so build IDs of any length are read.
 */
export function readBuildId(section: Uint8Array): string | undefined {
  if (section.length < noteHeaderSize) {
    return undefined;
  }

  const view = new DataView(section.buffer, section.byteOffset, section.byteLength);
  const nameSize = view.getUint32(0, true);
  const descriptorSize = view.getUint32(4, true);
  if (view.getUint32(8, true) !== NT_GNU_BUILD_ID) {
    return undefined;
  }
  const descriptorStart = noteHeaderSize + Math.ceil(nameSize / 4) * 4;
  const descriptorEnd = descriptorStart + descriptorSize;
  if (descriptorSize === 0 || descriptorEnd > section.length) {
    return undefined;
  }

  return Array.from(section.slice(descriptorStart, descriptorEnd))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Prints the build ID of the ELF file named in `args[0]` and returns the process exit code.
 */
export async function runCli(args: string[], io: CliIo = {}): Promise<number> {
  const stdout = io.stdout ?? console.log;
  const stderr = io.stderr ?? console.error;
  const filePath = args[0];

  if (!filePath) {
    stderr('Usage: elfy <path-to-elf-file>');
    return 1;
  }

  let fileHandle: FileHandle;
  try {
    fileHandle = await open(filePath, 'r');
  } catch (error) {
    stderr(`Could not open ${filePath}: ${(error as Error).message}`);
    return 1;
  }

  try {
    const dataSource: DataSource = {
      async read(offset: number, length: number): Promise<Uint8Array> {
        const buffer = new Uint8Array(length);
        const { bytesRead } = await fileHandle.read(buffer, 0, length, offset);
        return buffer.slice(0, bytesRead);
      },
    };

    const elf = new ElfFile(dataSource);
    const { success, section } = await elf.tryReadSection('.note.gnu.build-id');
    if (!success || !section) {
      stderr('Could not find .note.gnu.build-id section');
      return 1;
    }

    const buildId = readBuildId(section);
    if (!buildId) {
      stderr('Could not read the build ID from the .note.gnu.build-id section');
      return 1;
    }

    stdout(buildId);
    return 0;
  } finally {
    await fileHandle.close();
  }
}
