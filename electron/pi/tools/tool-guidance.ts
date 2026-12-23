import { writingLanguageText, type WritingLanguage } from '../../../src/shared/writing-language'
import { missingOpenProjectMessage, missingProjectDatabaseMessage } from './tool-outcome'

export function projectNotOpenMessage(language: WritingLanguage): string {
  return writingLanguageText(
    language,
    missingOpenProjectMessage('zh-CN'),
    missingOpenProjectMessage('en-US'),
  )
}

export function databaseNotReadyMessage(language: WritingLanguage): string {
  return writingLanguageText(
    language,
    missingProjectDatabaseMessage('zh-CN'),
    missingProjectDatabaseMessage('en-US'),
  )
}
