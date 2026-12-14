/** Operating system, desktop vs browser build, and the window's full-screen state. */
import { useEffect, useState } from 'react';
import { currentPlatform } from '@/utils/fileManager';

export function usePlatform() {
  const [platform] = useState<string>(currentPlatform);

  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);

  useEffect(() => {
    const electronAPI = (window as any).electronAPI;
    if (electronAPI?.onFullScreenChange) {
      electronAPI.isFullScreen?.().then((full: boolean) => setIsFullScreen(!!full));
      return electronAPI.onFullScreenChange((full: boolean) => setIsFullScreen(full));
    } else {
      const handleFsChange = () => {
        setIsFullScreen(!!document.fullscreenElement);
      };
      document.addEventListener('fullscreenchange', handleFsChange);
      return () => document.removeEventListener('fullscreenchange', handleFsChange);
    }
  }, []);

  const isElectron = typeof window !== 'undefined' && (window as any).electronAPI?.isDesktop === true;
  const isMac = platform === 'darwin';
  const isWin = platform === 'win32';

  return { platform, isElectron, isMac, isWin, isFullScreen };
}
