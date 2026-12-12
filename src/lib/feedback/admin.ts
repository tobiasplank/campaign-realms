/** Shapes of feedback and bug reports in the admin console (phase F) */
import type { CapturedError, FeedbackKind } from './sanitize';

export type ReportStatus = 'new' | 'in_progress';

export interface AdminFeedback {
  id: string;
  kind: FeedbackKind;
  message: string;
  contact: string | null;
  /** Username when the sender left contact details; null when anonymous */
  username: string | null;
  status: ReportStatus;
  note: string;
  createdAt: string;
}

export interface AdminBugReport {
  id: string;
  code: string;
  message: string;
  stack: string;
  route: string;
  version: string;
  userAgent: string;
  locale: string;
  comment: string;
  errors: CapturedError[];
  status: ReportStatus;
  note: string;
  createdAt: string;
}
