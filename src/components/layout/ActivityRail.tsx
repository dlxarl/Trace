/**
 * The activity rail at the far left: main views, data import / export and app
 * actions. Can show labels next to the icons (remembered per machine).
 */
import React, { useState } from 'react';
import {
  Blocks,
  CalendarRange,
  Download,
  FileInput,
  Keyboard,
  LayoutDashboard,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Table2,
  Upload,
} from 'lucide-react';
import { Tooltip } from '@/components/common/Tooltip';
import type { TabType } from '@/types';

const RailButton: React.FC<{ active?: boolean; title: string; label: string; expanded?: boolean; shortcut?: string; onClick?: () => void; children: React.ReactNode }> = ({
  active,
  title,
  label,
  expanded,
  shortcut,
  onClick,
  children,
}) => {
  const description = RAIL_HELP[label] ?? (title.includes('—') ? title.split('—').slice(1).join('—').trim() : undefined);
  return (
    <Tooltip tip={{ title: label, shortcut, description }}>
      <button
        type="button"
        onClick={onClick}
        className={`relative h-[28px] flex items-center rounded-[3px] [&>svg]:w-[15px] [&>svg]:h-[15px] [&>svg]:shrink-0 ${
          expanded ? 'w-full px-2 gap-2.5 justify-start' : 'w-[30px] justify-center'
        } ${
          active
            ? 'text-zinc-100 before:absolute before:-left-[4px] before:top-1 before:bottom-1 before:w-[2px] before:bg-[var(--t-accent)]'
            : 'text-zinc-500 hover:text-zinc-200 hover:bg-[var(--t-hover)]'
        }`}
      >
        {children}
        {expanded && (
          <>
            <span className="text-[11.5px] truncate flex-1 text-left">{label}</span>
            {shortcut && <span className="text-[10px] text-zinc-600 font-mono shrink-0">{shortcut}</span>}
          </>
        )}
      </button>
    </Tooltip>
  );
};

/** What each rail button does, in one line. */
const RAIL_HELP: Record<string, string> = {
  Graph: 'The investigation as a link graph: drag, connect and filter entities.',
  'Case brief': 'Objective, key numbers and the working document of this case.',
  Records: 'Every entity as a sortable table or cards, with bulk tag, merge and delete.',
  Search: 'Search names, aliases, attributes, sources and notes.',
  Timeline: 'Relationship periods and source dates on one time axis.',
  Tools: 'Run OSINT tools, browse the marketplace, manage the MCP server.',
  'Import data': 'Add results from SpiderFoot, CSV files, indicator lists or JSON, after a review.',
  'Import case': 'Open an investigation from a .zip or folder as a new case.',
  'Export case': 'Save this case as a .zip you can share or back up.',
  Shortcuts: 'All keyboard shortcuts in one sheet.',
  Settings: 'Appearance, saving, storage, network and updates.',
  Collapse: 'Hide the labels and keep only icons.',
  'Show labels': 'Show a name next to each icon.',
};

const RailGroup: React.FC<{ title: string; expanded: boolean }> = ({ title, expanded }) =>
  expanded ? <div className="t-label px-2 pt-2 pb-0.5 w-full">{title}</div> : <div className="w-5 h-px bg-[var(--t-border)] my-1" aria-hidden />;

interface ActivityRailProps {
  activeTabType?: TabType;
  activeProjectId?: string;
  isDesktop?: boolean;
  onOpenTab: (type: TabType, targetId?: string, title?: string) => void;
  onImportData?: () => void;
  onImportZip: () => void;
  onExportZip: () => void;
  onOpenShortcuts?: () => void;
  onOpenSettings?: () => void;
}

export const ActivityRail: React.FC<ActivityRailProps> = ({
  activeTabType,
  activeProjectId,
  isDesktop,
  onOpenTab,
  onImportData,
  onImportZip,
  onExportZip,
  onOpenShortcuts,
  onOpenSettings,
}) => {
  const [railExpanded, setRailExpanded] = useState<boolean>(() => {
    try {
      return localStorage.getItem('trace_rail_expanded') === '1';
    } catch {
      return false;
    }
  });
  const toggleRail = () =>
    setRailExpanded((v) => {
      try {
        localStorage.setItem('trace_rail_expanded', v ? '0' : '1');
      } catch {
        /* preference lasts for this session */
      }
      return !v;
    });

  return (
  <nav
    aria-label="Main navigation"
    className={`${railExpanded ? 'w-[148px] items-stretch px-1.5' : 'w-[38px] items-center'} shrink-0 flex flex-col py-1.5 gap-0.5 border-r border-[var(--t-border)] bg-[var(--t-bg)]`}
  >
    <RailGroup title="View" expanded={railExpanded} />
    <RailButton expanded={railExpanded} label="Graph" shortcut="⌘G" active={activeTabType === 'graph'} title="Graph  (⌘G)" onClick={() => onOpenTab('graph', undefined, 'Interactive Graph')}>
      <Network />
    </RailButton>
    <RailButton expanded={railExpanded} label="Case brief" shortcut="⌘O" active={activeTabType === 'overview'} title="Case brief  (⌘O)" onClick={() => onOpenTab('overview', undefined, 'Project Overview')}>
      <LayoutDashboard />
    </RailButton>
 <RailButton expanded={railExpanded} label="Records" active={activeTabType === 'records'} title="Records — all entities as a sortable table or cards, with bulk actions" onClick={() => onOpenTab('records', undefined, 'Records')}>
      <Table2 />
    </RailButton>
    <RailButton expanded={railExpanded} label="Search" shortcut="⌘F" active={activeTabType === 'search'} title="Full-text search  (⌘F)" onClick={() => onOpenTab('search', undefined, 'Full-Text Search')}>
      <Search />
    </RailButton>
    <RailButton expanded={railExpanded} label="Timeline" active={activeTabType === 'timeline'} title="Timeline — relationship periods and source dates" onClick={() => onOpenTab('timeline', undefined, 'Timeline')}>
      <CalendarRange />
    </RailButton>
    <RailGroup title="Tools" expanded={railExpanded} />
    <RailButton expanded={railExpanded} label="Tools" active={activeTabType === 'tools'} title={isDesktop ? 'Tools — run OSINT tools, marketplace, MCP' : 'Tools — OSINT tool marketplace'} onClick={() => onOpenTab('tools', undefined, 'Tools')}>
      <Blocks />
    </RailButton>
    <div className="flex-1" />
    <RailGroup title="Data" expanded={railExpanded} />
    {onImportData && activeProjectId && (
      <RailButton expanded={railExpanded} label="Import data" title="Import tool output (SpiderFoot, CSV, indicator list, JSON)" onClick={onImportData}>
        <FileInput />
      </RailButton>
    )}
    <RailButton expanded={railExpanded} label="Import case" title="Import case archive (.zip) or folder" onClick={onImportZip}>
      <Upload />
    </RailButton>
    <RailButton expanded={railExpanded} label="Export case" title="Export case archive (.zip)" onClick={onExportZip}>
      <Download />
    </RailButton>
    <RailGroup title="App" expanded={railExpanded} />
    {onOpenShortcuts && (
      <RailButton expanded={railExpanded} label="Shortcuts" shortcut="?" title="Keyboard shortcuts  (?)" onClick={onOpenShortcuts}>
        <Keyboard />
      </RailButton>
    )}
    {onOpenSettings && (
      <RailButton expanded={railExpanded} label="Settings" shortcut="⌘," title="Settings  (⌘,)" onClick={onOpenSettings}>
        <Settings />
      </RailButton>
    )}
    <RailButton expanded={railExpanded} label={railExpanded ? 'Collapse' : 'Show labels'} title={railExpanded ? 'Collapse to icons' : 'Show labels next to icons'} onClick={toggleRail}>
      {railExpanded ? <PanelLeftClose /> : <PanelLeftOpen />}
    </RailButton>
  </nav>
  );
};
