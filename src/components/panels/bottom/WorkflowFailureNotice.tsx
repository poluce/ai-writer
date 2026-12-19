import { AlertTriangle } from 'lucide-react'
import type { WorkflowRun } from '../../../stores/workflow-store'
import { presentWorkflowFailure } from './workflow-failure-presentation'

export function WorkflowFailureNotice({ run }: { run: WorkflowRun }) {
  const locale = run.uiLocale
  const currentStep = run.steps[run.currentStepIndex] || run.steps[0]
  const failedStep = run.steps.find(step => step.status === 'failed')
  const failureCode = run.failureCode ?? failedStep?.failureCode ?? currentStep?.failureCode
  const error = run.error || failedStep?.error || currentStep?.error
  const isUnpersistedChapterDraft = run.type === 'chapter_finalize'
    && run.steps.every(step => step.status !== 'completed')

  const presentation = presentWorkflowFailure(
    failureCode,
    error,
    locale,
    isUnpersistedChapterDraft,
  )

  return (
    <div
      role="alert"
      className="mt-2 flex gap-2 rounded-md px-2.5 py-2 text-xs leading-relaxed"
      style={{
        color: 'var(--color-error-text)',
        backgroundColor: 'color-mix(in srgb, var(--color-error) 10%, transparent)',
        border: '1px solid color-mix(in srgb, var(--color-error) 35%, transparent)',
      }}
    >
      <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-medium m-0">{presentation.heading}</p>
        <p className="m-0 mt-0.5 break-words">{presentation.reason}</p>
        {presentation.persistence && <p className="m-0 mt-1">{presentation.persistence}</p>}
      </div>
    </div>
  )
}
