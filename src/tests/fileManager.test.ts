import { describe, expect, it } from 'vitest';
import { showInFileManager } from '@/utils/fileManager';

describe('file manager label', () => {
  it('uses the name the system uses', () => {
    expect(showInFileManager('darwin')).toBe('Show in Finder');
    expect(showInFileManager('win32')).toBe('Show in Explorer');
    expect(showInFileManager('linux')).toBe('Show in file manager');
    expect(showInFileManager('freebsd')).toBe('Show in file manager');
  });
});
