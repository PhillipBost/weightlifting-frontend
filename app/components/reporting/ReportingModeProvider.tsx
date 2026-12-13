'use client';

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import type {
  DataCorrectionIssueCategory,
  PageReportingContext,
  RelatedEntityRef,
  StagedFlagTarget,
} from '@/lib/reporting/types';
import { ReportingStagingBar } from './ReportingStagingBar';
import { ReportingSubmissionDrawer } from './ReportingSubmissionDrawer';

export interface SubmittedTicketSummary {
  ticket_id: string;
  ticket_number: string;
  tracking_code: string;
  status: string;
  created_at: string;
}

interface ReportingModeContextValue {
  isReportingMode: boolean;
  setReportingMode: (active: boolean) => void;
  toggleReportingMode: () => void;
  exitReportingMode: () => void;
  pageContext: PageReportingContext | null;
  registerPageContext: (ctx: PageReportingContext | null) => void;
  stagedItems: StagedFlagTarget[];
  isTargetStaged: (key: string) => boolean;
  toggleStagedItem: (target: StagedFlagTarget) => void;
  addStagedItem: (target: StagedFlagTarget) => void;
  updateStagedItem: (
    key: string,
    patch: Partial<
      Pick<StagedFlagTarget, 'issue_category' | 'item_notes' | 'related_entities'>
    >
  ) => void;
  applyCategoryToAll: (category: DataCorrectionIssueCategory) => void;
  removeStagedItem: (key: string) => void;
  clearStagedItems: () => void;
  isDrawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  lastSubmittedTicket: SubmittedTicketSummary | null;
  setLastSubmittedTicket: (ticket: SubmittedTicketSummary | null) => void;
}

const ReportingModeContext = createContext<ReportingModeContextValue | undefined>(
  undefined
);

export function useReportingMode() {
  const ctx = useContext(ReportingModeContext);
  if (!ctx) {
    throw new Error('useReportingMode must be used within ReportingModeProvider');
  }
  return ctx;
}

/**
 * Registers the current Athlete or Meet page as eligible for Issue Reporting Mode.
 * Cleans up automatically on unmount.
 */
export function useRegisterReportingPage(ctx: PageReportingContext | null) {
  const { registerPageContext } = useReportingMode();
  const key = ctx
    ? `${ctx.page_data_source}|${ctx.page_entity_type}|${ctx.page_entity_id}|${ctx.page_url}|${ctx.page_title}|${ctx.primary_lifter_id ?? ''}|${ctx.primary_membership_number ?? ''}|${ctx.official_url || ''}`
    : '';

  useEffect(() => {
    registerPageContext(ctx);
    return () => registerPageContext(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, registerPageContext]);
}

export function ReportingModeProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [isReportingMode, setIsReportingMode] = useState(false);
  const [pageContext, setPageContext] = useState<PageReportingContext | null>(null);
  const [stagedItems, setStagedItems] = useState<StagedFlagTarget[]>([]);
  const [isDrawerOpen, setDrawerOpen] = useState(false);
  const [lastSubmittedTicket, setLastSubmittedTicket] =
    useState<SubmittedTicketSummary | null>(null);

  // Single-page staging: reset Reporting Mode cleanly on route changes
  useEffect(() => {
    setIsReportingMode(false);
    setStagedItems([]);
    setDrawerOpen(false);
    setLastSubmittedTicket(null);
  }, [pathname]);

  // Warn before browser refresh/tab close if unsent flags are staged
  useEffect(() => {
    if (!isReportingMode || stagedItems.length === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isReportingMode, stagedItems.length]);

  const registerPageContext = useCallback((ctx: PageReportingContext | null) => {
    setPageContext(ctx);
  }, []);

  const exitReportingMode = useCallback(() => {
    setIsReportingMode(false);
    setDrawerOpen(false);
    setStagedItems([]);
    setLastSubmittedTicket(null);
  }, []);

  const setReportingMode = useCallback(
    (active: boolean) => {
      if (!active) {
        exitReportingMode();
      } else {
        setLastSubmittedTicket(null);
        setIsReportingMode(true);
      }
    },
    [exitReportingMode]
  );

  const toggleReportingMode = useCallback(() => {
    setIsReportingMode((prev) => {
      if (prev) {
        setDrawerOpen(false);
        setStagedItems([]);
        setLastSubmittedTicket(null);
        return false;
      }
      setLastSubmittedTicket(null);
      return true;
    });
  }, []);

  const isTargetStaged = useCallback(
    (key: string) => stagedItems.some((item) => item.key === key),
    [stagedItems]
  );

  const toggleStagedItem = useCallback((target: StagedFlagTarget) => {
    setStagedItems((prev) => {
      const exists = prev.some((item) => item.key === target.key);
      if (exists) {
        return prev.filter((item) => item.key !== target.key);
      }
      return [...prev, target];
    });
  }, []);

  const addStagedItem = useCallback((target: StagedFlagTarget) => {
    setStagedItems((prev) => {
      if (prev.some((item) => item.key === target.key)) return prev;
      return [...prev, target];
    });
  }, []);

  const updateStagedItem = useCallback(
    (
      key: string,
      patch: Partial<
        Pick<StagedFlagTarget, 'issue_category' | 'item_notes' | 'related_entities'>
      >
    ) => {
      setStagedItems((prev) =>
        prev.map((item) => (item.key === key ? { ...item, ...patch } : item))
      );
    },
    []
  );

  const applyCategoryToAll = useCallback(
    (category: DataCorrectionIssueCategory) => {
      setStagedItems((prev) =>
        prev.map((item) => ({ ...item, issue_category: category }))
      );
    },
    []
  );

  const removeStagedItem = useCallback((key: string) => {
    setStagedItems((prev) => prev.filter((item) => item.key !== key));
  }, []);

  const clearStagedItems = useCallback(() => {
    setStagedItems([]);
  }, []);

  const value = useMemo<ReportingModeContextValue>(
    () => ({
      isReportingMode,
      setReportingMode,
      toggleReportingMode,
      exitReportingMode,
      pageContext,
      registerPageContext,
      stagedItems,
      isTargetStaged,
      toggleStagedItem,
      addStagedItem,
      updateStagedItem,
      applyCategoryToAll,
      removeStagedItem,
      clearStagedItems,
      isDrawerOpen,
      setDrawerOpen,
      lastSubmittedTicket,
      setLastSubmittedTicket,
    }),
    [
      isReportingMode,
      setReportingMode,
      toggleReportingMode,
      exitReportingMode,
      pageContext,
      registerPageContext,
      stagedItems,
      isTargetStaged,
      toggleStagedItem,
      addStagedItem,
      updateStagedItem,
      applyCategoryToAll,
      removeStagedItem,
      clearStagedItems,
      isDrawerOpen,
      lastSubmittedTicket,
    ]
  );

  return (
    <ReportingModeContext.Provider value={value}>
      <div className={isReportingMode && pageContext ? 'pb-36 md:pb-28' : undefined}>
        {children}
      </div>
      <ReportingStagingBar />
      <ReportingSubmissionDrawer />
    </ReportingModeContext.Provider>
  );
}
