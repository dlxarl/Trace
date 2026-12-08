/**
 * Widths of the left and right side panels, persisted in localStorage and
 * capped so the central workspace stays usable on smaller displays.
 */
import { useEffect, useState } from 'react';

export function usePanelWidths() {
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('trace_sidebar_left_width');
    return saved ? Math.max(220, Math.min(600, parseInt(saved, 10))) : 270;
  });
  const [rightSidebarWidth, setRightSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('trace_sidebar_right_width');
    return saved ? Math.max(240, Math.min(650, parseInt(saved, 10))) : 300;
  });

  // Keep the central workspace usable on smaller displays (1280px and up):
  // side panels never take more than ~22–24% of the window each.
  const [viewportWidth, setViewportWidth] = useState<number>(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const effectiveLeftWidth = Math.min(leftSidebarWidth, Math.max(230, Math.round(viewportWidth * 0.22)));
  const effectiveRightWidth = Math.min(rightSidebarWidth, Math.max(250, Math.round(viewportWidth * 0.24)));

  const handleLeftResize = (newWidth: number) => {
    const clamped = Math.max(220, Math.min(600, newWidth));
    setLeftSidebarWidth(clamped);
    localStorage.setItem('trace_sidebar_left_width', clamped.toString());
  };

  const handleRightResize = (newWidth: number) => {
    const clamped = Math.max(240, Math.min(650, newWidth));
    setRightSidebarWidth(clamped);
    localStorage.setItem('trace_sidebar_right_width', clamped.toString());
  };

  return { leftWidth: effectiveLeftWidth, rightWidth: effectiveRightWidth, handleLeftResize, handleRightResize };
}
