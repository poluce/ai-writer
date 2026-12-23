/**
 * 单条消息渲染：用户气泡、助手 Markdown、工具折叠条 / 确认卡 / 产物卡。
 */
import { useState } from 'react'
import {
  Check,
  Copy,
  ChevronRight,
  ChevronDown,
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
} from 'lucide-react'
import type { AgentMessage as AgentMessageType } from '../../../stores/agent-store'
import type { ToolCallInfo } from '../../../shared/agent-ui-types'
import { useI18n } from '../../i18n/use-i18n'
import MarkdownContent, { StreamingCursor } from '../../ui/MarkdownContent'
import ToolCallBlock from './ToolCallBlock'
import ConfirmCard from './ConfirmCard'
import { HoverTip } from '../../ui/HoverTip'
import ArtifactCard from './ArtifactCard'
import '../../../styles/agent-tools.css'

interface Props {
  message: AgentMessageType
}

type LocaleText = (zh: string, en: string) => string

function getToolSummary(toolCalls: ToolCallInfo[], text: LocaleText) {
  const uniqueToolNames = Array.from(new Set(toolCalls.map(tc => tc.toolName)))
  const hasWaitingConfirm = toolCalls.some(tc => tc.status === 'waiting_confirm')
  if (hasWaitingConfirm) {
    return {
      hasWaitingConfirm,
      statusIcon: <AlertTriangle size={12} className="text-[var(--color-warning)] shrink-0 animate-pulse" />,
      statusText: text('需要确认操作', 'Action requires confirmation'),
      uniqueToolNames,
    }
  }

  const runningCall = toolCalls.find(tc => tc.status === 'running' || tc.status === 'pending')
  if (runningCall) {
    return {
      hasWaitingConfirm,
      statusIcon: <Loader2 size={12} className="text-[var(--color-accent)] shrink-0 animate-spin" />,
      statusText: text(
        `正在执行: ${runningCall.toolName || '工具'}...`,
        `Running: ${runningCall.toolName || 'tool'}...`,
      ),
      uniqueToolNames,
    }
  }

  if (toolCalls.some(tc => tc.status === 'failed')) {
    return {
      hasWaitingConfirm,
      statusIcon: <XCircle size={12} className="text-[var(--color-error)] shrink-0" />,
      statusText: text('执行完成（包含失败项）', 'Completed with errors'),
      uniqueToolNames,
    }
  }

  return {
    hasWaitingConfirm,
    statusIcon: <CheckCircle2 size={12} className="text-[var(--color-success)] shrink-0" />,
    statusText: text(`已执行 ${toolCalls.length} 个操作`, `Executed ${toolCalls.length} tools`),
    uniqueToolNames,
  }
}

function renderToolCall(tc: ToolCallInfo) {
  if (tc.status === 'waiting_confirm') {
    return <ConfirmCard key={tc.id} toolCall={tc} />
  }
  return <ToolCallBlock key={tc.id} toolCall={tc} />
}

function ToolCallsCollapsibleSection({
  toolCalls,
  text,
}: {
  toolCalls: ToolCallInfo[]
  text: LocaleText
}) {
  const summary = getToolSummary(toolCalls, text)
  const [expanded, setExpanded] = useState(summary.hasWaitingConfirm)
  const [wasWaitingConfirm, setWasWaitingConfirm] = useState(summary.hasWaitingConfirm)
  // 待确认操作首次出现时自动展开全部工具明细；之后仍允许作者手动收起。
  if (wasWaitingConfirm !== summary.hasWaitingConfirm) {
    setWasWaitingConfirm(summary.hasWaitingConfirm)
    if (summary.hasWaitingConfirm) setExpanded(true)
  }

  const visibleCalls = expanded
    ? toolCalls
    : toolCalls.filter(tc => tc.status === 'waiting_confirm')

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full min-w-0 flex flex-nowrap items-center gap-1.5 px-2.5 py-1 rounded-md text-[0.72rem] transition-colors cursor-pointer select-none overflow-hidden hover:bg-[var(--color-hover)]"
        style={{
          backgroundColor: 'var(--color-bg-secondary)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text-secondary)',
        }}
      >
        {summary.statusIcon}
        {/* 状态文案固定单行：它是这一行的主体信息，不能被 flex 压缩成一字一行。 */}
        <span className="font-medium whitespace-nowrap shrink-0 text-[var(--color-text)]">
          {summary.statusText}
        </span>
        {summary.uniqueToolNames.length > 0 && (
          <HoverTip content={summary.uniqueToolNames.join(' · ')}>
          <span
            className="truncate flex-1 min-w-0 opacity-75 text-[var(--color-text-muted)]"
          >
            · {summary.uniqueToolNames.join(' · ')}
          </span>
          </HoverTip>
        )}
        <span className="ml-auto flex items-center gap-1 text-[0.68rem] opacity-60 shrink-0 whitespace-nowrap">
          <span>{expanded ? text('收起', 'Hide') : text('详情', 'Details')}</span>
          {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </span>
      </button>

      {visibleCalls.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {visibleCalls.map(renderToolCall)}
        </div>
      )}
    </div>
  )
}

export default function AgentMessage({ message }: Props) {
  const { role, content, streaming, toolCalls, artifacts } = message
  const { text } = useI18n()
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(content)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  let copyTitle = text('复制消息', 'Copy message')
  if (copyState === 'copied') {
    copyTitle = text('已复制', 'Copied')
  }

  const copyButton = (
    <>
      <HoverTip content={copyTitle}>
      <button
        type="button"
        aria-label={text('复制消息', 'Copy message')}
        disabled={!content || streaming}
        onClick={() => void copyMessage()}
        className="flex h-5 w-5 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 disabled:cursor-not-allowed disabled:opacity-0 hover:bg-[var(--color-hover)]"
        style={{ color: 'var(--color-text-muted)' }}
      >
        {copyState === 'copied' ? <Check size={12} /> : <Copy size={12} />}
      </button>
      </HoverTip>
      {copyState === 'failed' && <span role="alert" className="sr-only">{text('无法复制这条消息', 'Could not copy this message')}</span>}
    </>
  )

  if (role === 'user') {
    return (
      <div className="group flex flex-col items-end mb-2">
        <div
          className="max-w-[88%] px-3 py-2 rounded-2xl text-xs leading-relaxed break-words whitespace-pre-wrap"
          style={{
            backgroundColor: 'rgba(var(--color-accent-rgb), 0.12)',
            border: '1px solid rgba(var(--color-accent-rgb), 0.2)',
            color: 'var(--color-text)',
          }}
        >
          {content}
        </div>
        <div className="mt-0.5">
          {copyButton}
        </div>
      </div>
    )
  }

  return (
    <div className="group flex justify-start mb-2">
      <div
        className="max-w-full text-xs leading-relaxed break-words w-full"
        style={{ color: 'var(--color-text)' }}
      >
        {toolCalls && toolCalls.length > 0 && (
          <ToolCallsCollapsibleSection
            toolCalls={toolCalls}
            text={text}
          />
        )}

        {content ? (
          <div>
            <MarkdownContent content={content} streaming={streaming} />
          </div>
        ) : (
          <div className="flex items-center justify-end min-h-[16px]">
            {streaming && (
              <span className="inline-flex items-center h-4 mr-auto">
                <StreamingCursor />
              </span>
            )}
          </div>
        )}

        {content || streaming ? (
          <div className="flex items-center justify-start mt-1 pt-0.5">
            {copyButton}
          </div>
        ) : null}

        {artifacts && artifacts.length > 0 && (
          <div className="mt-2">
            {artifacts.map((a, i) => (
              <ArtifactCard key={`artifact-${i}`} artifact={a} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
