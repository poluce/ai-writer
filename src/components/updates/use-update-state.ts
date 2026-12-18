import { useCallback, useEffect, useMemo, useState } from 'react'


import {
  getUpdatePresentation,
  type UpdateError,
  type UpdateState,
} from '../../services/update-presentation'
import { isElectron } from '../../services/clients/environment-client'
import { onUpdateState, updateCheck, updateDeferReminder, updateDownload, updateGetState, updateOpenRelease, updateQuitAndInstall } from '../../services/clients/update-client'


const disabledState: UpdateState = {
  status: 'disabled',
  currentVersion: '',
  isReminderDeferred: false,
}

const fallbackCheckError: UpdateError = {
  code: 'CHECK_FAILED',
  phase: 'check',
  reason: 'unknown',
  retryable: true,
  safeTechnicalDetails: 'UPDATE_OPERATION_FAILED',
}

const fallbackReminderError: UpdateError = {
  code: 'REMINDER_NOT_AVAILABLE',
  phase: 'reminder',
  reason: 'reminder-unavailable',
  retryable: false,
  safeTechnicalDetails: 'REMINDER_NOT_AVAILABLE',
}

const fallbackInstallError: UpdateError = {
  code: 'INSTALL_FAILED',
  phase: 'install',
  reason: 'install-failed',
  retryable: true,
  safeTechnicalDetails: 'INSTALL_FAILED',
}

const fallbackDownloadError: UpdateError = {
  code: 'DOWNLOAD_FAILED',
  phase: 'download',
  reason: 'unknown',
  retryable: true,
  safeTechnicalDetails: 'UPDATE_OPERATION_FAILED',
}

const fallbackOpenReleaseError: UpdateError = {
  code: 'OPEN_RELEASE_FAILED',
  phase: 'navigation',
  reason: 'open-release-failed',
  retryable: true,
  safeTechnicalDetails: 'OPEN_RELEASE_FAILED',
}

const MAX_TIMER_DELAY_MS = 2_147_000_000

/**
 * setTimeout 在约 24.8 天后会溢出；30 天提醒必须拆成多段，并在每段
 * 到期后依据当前时钟重新计算。返回值用于版本切换和组件卸载时取消。
 */
export function scheduleReminderRefresh(
  reminderUntil: string,
  refresh: () => void | Promise<void>,
  now: () => number = Date.now,
): () => void {
  const deadline = Date.parse(reminderUntil)
  if (!Number.isFinite(deadline)) return () => {}

  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const arm = () => {
    if (cancelled) return
    const remaining = deadline - now()
    const delay = Math.max(0, Math.min(remaining, MAX_TIMER_DELAY_MS))
    timer = setTimeout(() => {
      if (cancelled) return
      if (deadline > now()) {
        arm()
        return
      }
      void refresh()
    }, delay)
  }
  arm()

  return () => {
    cancelled = true
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** 将 IPC 订阅和更新操作集中在一个可替换的状态边界内。 */
export function useUpdateState() {
  const [state, setState] = useState<UpdateState>(disabledState)
  const [manualCheckRequested, setManualCheckRequested] = useState(false)
  const [manualActionError, setManualActionError] = useState<UpdateError>()
  const [isDeferring, setIsDeferring] = useState(false)
  const [lastReminderDays, setLastReminderDays] = useState<7 | 30>(7)

  useEffect(() => {
    if (!isElectron()) return undefined

    let mounted = true
    const applyState = (nextState?: UpdateState) => {
      // 通道未实现或返回空值时按“更新不可用”处理，保证消费方总能拿到稳定状态。
      if (mounted) setState(nextState ?? disabledState)
    }
    const unsubscribe = onUpdateState(applyState)
    void updateGetState().then(applyState).catch(() => applyState(disabledState))

    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (
      !isElectron()
      || !state.availableVersion
      || !state.reminderUntil
      || !state.isReminderDeferred
    ) return undefined

    let active = true
    const cancel = scheduleReminderRefresh(state.reminderUntil, async () => {
      try {
        const refreshed = await updateGetState()
        if (active) setState(refreshed)
      } catch {
        // 下一次主进程状态事件或手动检查仍可恢复；不制造误导性错误卡。
      }
    })
    return () => {
      active = false
      cancel()
    }
  }, [state.availableVersion, state.isReminderDeferred, state.reminderUntil])

  const presentation = useMemo(
    () => getUpdatePresentation({ state, manualCheckRequested, manualActionError }),
    [manualActionError, manualCheckRequested, state],
  )

  const checkForUpdates = useCallback(async () => {
    if (!presentation.canCheck || !isElectron()) return
    setManualCheckRequested(true)
    setManualActionError(undefined)
    try {
      const response = await updateCheck()
      setState(response.state)
      setManualActionError(response.error)
    } catch {
      setManualActionError(fallbackCheckError)
    }
  }, [presentation.canCheck])

  const deferReminder = useCallback(async (days: 7 | 30) => {
    if (!presentation.canDefer || !isElectron()) return
    setLastReminderDays(days)
    setIsDeferring(true)
    setManualActionError(undefined)
    try {
      const response = await updateDeferReminder(days)
      setState(response.state)
      setManualActionError(response.error)
      if (response.success) setManualCheckRequested(false)
    } catch {
      setManualActionError(fallbackReminderError)
    } finally {
      setIsDeferring(false)
    }
  }, [presentation.canDefer])

  const downloadUpdate = useCallback(async () => {
    if (!presentation.canDownload || !isElectron()) return
    setManualActionError(undefined)
    try {
      const response = await updateDownload()
      setState(response.state)
      setManualActionError(response.error)
    } catch {
      setManualActionError(fallbackDownloadError)
    }
  }, [presentation.canDownload])

  const openRelease = useCallback(async () => {
    if (!presentation.canOpenRelease || !isElectron()) return
    setManualActionError(undefined)
    try {
      const response = await updateOpenRelease()
      setState(response.state)
      setManualActionError(response.error)
    } catch {
      setManualActionError(fallbackOpenReleaseError)
    }
  }, [presentation.canOpenRelease])

  const requestInstall = useCallback(async () => {
    if (!presentation.canInstall || !isElectron()) return
    setManualActionError(undefined)
    try {
      const response = await updateQuitAndInstall()
      setState(response.state)
      setManualActionError(response.error)
    } catch {
      setManualActionError(fallbackInstallError)
    }
  }, [presentation.canInstall])

  return {
    state,
    presentation,
    manualActionError,
    isDeferring,
    lastReminderDays,
    checkForUpdates,
    deferReminder,
    downloadUpdate,
    openRelease,
    requestInstall,
  }
}
