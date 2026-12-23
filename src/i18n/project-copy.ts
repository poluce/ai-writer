import { appErrorMessage } from './app-errors'
import { localize } from './core'
import { readActiveLocale } from '../shared/active-locale'

export type LocalizedProjectCopy = Readonly<{
  zhCNText: string
  enUSText: string
}>

export function projectText(zhCNText: string, enUSText: string): string {
  return localize(readActiveLocale(), zhCNText, enUSText)
}

export function projectCopy(zhCNText: string, enUSText: string): LocalizedProjectCopy {
  return { zhCNText, enUSText }
}

export function joinProjectCopy(
  separator: string,
  ...copies: LocalizedProjectCopy[]
): LocalizedProjectCopy {
  return projectCopy(
    copies.map(copy => copy.zhCNText).join(separator),
    copies.map(copy => copy.enUSText).join(separator),
  )
}

export function projectError(
  error: unknown,
  fallbackZhCN = '发生未知错误。',
  fallbackEnUS = 'Something went wrong.',
): string {
  if (error === undefined || error === null || error === '') {
    return projectText(fallbackZhCN, fallbackEnUS)
  }
  return appErrorMessage(readActiveLocale(), error)
}

export function projectErrorCopy(
  error: unknown,
  fallbackZhCN = '发生未知错误。',
  fallbackEnUS = 'Something went wrong.',
): LocalizedProjectCopy {
  if (error === undefined || error === null || error === '') {
    return projectCopy(fallbackZhCN, fallbackEnUS)
  }
  return projectCopy(
    appErrorMessage('zh-CN', error),
    appErrorMessage('en-US', error),
  )
}

export function projectOperationCopy(operation: 'create' | 'open'): LocalizedProjectCopy {
  return operation === 'create'
    ? projectCopy('创建', 'create')
    : projectCopy('打开', 'open')
}
