/**
 * 审稿问题严重度图标。
 * 配色与文案位于 review-severity.ts。
 */
import { AlertTriangle, CheckCircle, HelpCircle } from 'lucide-react'
import type { ReviewIssue } from './review-report-shared'

export function SeverityIcon({ severity }: { severity: ReviewIssue['severity'] }) {
  if (severity === 'unknown') return <HelpCircle size={14} className="flex-shrink-0 text-[var(--color-text-muted)]" />
  if (severity === 'error') return <AlertTriangle size={14} className="flex-shrink-0" style={{ color: 'var(--color-error)' }} />
  if (severity === 'warning') return <AlertTriangle size={14} className="flex-shrink-0" style={{ color: 'var(--color-warning)' }} />
  return <CheckCircle size={14} className="flex-shrink-0" style={{ color: 'var(--color-success)' }} />
}
