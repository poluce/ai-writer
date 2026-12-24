import { localizeNovelConfigFacts } from '../../src/shared/novel-config-localization'
import {
  goldenFingerForPrompt,
  isGoldenFingerEnabled,
} from '../../src/shared/novel-config-fields'
import { writingLanguageText, type WritingLanguage } from '../../src/shared/writing-language'
import type { ProjectCoreData } from '../../src/shared/contracts/project-core'
import type { ProjectInformationSnapshot } from '../repositories/update-ledger-repository'

export function formatProjectInformationText(
  core: ProjectCoreData | ProjectInformationSnapshot,
  language: WritingLanguage,
  revision: number,
): string {
  const modelFacts = localizeNovelConfigFacts({
    genre: core.genre,
    targetAudience: core.targetAudience,
    plotStructure: core.plotStructure,
    narrativePOV: core.narrativePov,
  }, language)
  const label = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const parts: string[] = [
    `## ${label('当前项目信息', 'Current project information')}`,
    `${label('修订号', 'Revision')}: ${revision}`,
    `${label('项目名称', 'Project name')}: ${core.projectName}`,
  ]
  if (modelFacts.genre) {
    parts.push(`${label('类型', 'Genre')}: ${modelFacts.genre}${core.subGenre ? ` · ${core.subGenre}` : ''}`)
  }
  if (modelFacts.targetAudience) {
    parts.push(`${label('目标读者', 'Target readers')}: ${modelFacts.targetAudience}`)
  }
  if (core.totalChapters) {
    parts.push(`${label('计划章节数', 'Planned chapters')}: ${core.totalChapters}`)
  }
  if (core.wordsPerChapter) {
    parts.push(`${label('每章最少字数', 'Minimum words per chapter')}: ${core.wordsPerChapter}`)
  }
  if (modelFacts.plotStructure) {
    parts.push(`${label('故事结构', 'Story structure')}: ${modelFacts.plotStructure}`)
  }
  if (modelFacts.narrativePOV) {
    parts.push(`${label('叙事视角', 'Point of view')}: ${modelFacts.narrativePOV}`)
  }
  if (core.coreOutline) {
    parts.push(`${label('核心大纲', 'Core outline')}: ${core.coreOutline}`)
  }
  const goldenFinger = goldenFingerForPrompt(core as ProjectCoreData)
  if (goldenFinger) {
    parts.push(`${label('金手指', 'Golden finger')}: ${goldenFinger}`)
  } else if (!isGoldenFingerEnabled(core as ProjectCoreData)) {
    parts.push(`${label('金手指', 'Golden finger')}: ${label('不需要', 'Not needed')}`)
  }
  if (core.worldSetting) {
    parts.push(`${label('世界观设定', 'World setting')}: ${core.worldSetting}`)
  }
  if (core.protagonistProfile) {
    parts.push(`${label('主角人设', 'Protagonist profile')}: ${core.protagonistProfile}`)
  }
  if (core.writingStyle) {
    parts.push(`${label('写作风格', 'Writing style')}: ${core.writingStyle}`)
  }
  if ('globalGuidance' in core && core.globalGuidance) {
    parts.push(`${label('写作要求', 'Writing rules')}: ${core.globalGuidance}`)
  }
  if ('premise' in core && core.premise) {
    parts.push(`${label('故事前提', 'Story premise')}: ${core.premise}`)
  }
  if ('worldbuilding' in core && core.worldbuilding) {
    parts.push(`${label('故事架构世界观', 'Architecture worldbuilding')}: ${core.worldbuilding}`)
  }
  if ('synopsis' in core && core.synopsis) {
    parts.push(`${label('故事大纲', 'Story outline')}: ${core.synopsis}`)
  }
  return parts.join('\n')
}

export function formatProjectInformationDiff(
  previous: ProjectInformationSnapshot,
  current: ProjectInformationSnapshot,
  language: WritingLanguage,
  previousRevision: number,
  currentRevision: number,
): string {
  const label = (zhCN: string, enUS: string) => writingLanguageText(language, zhCN, enUS)
  const fields: Array<[keyof ProjectInformationSnapshot, string, string]> = [
    ['projectName', '项目名称', 'Project name'],
    ['genre', '类型', 'Genre'],
    ['subGenre', '细分流派', 'Subgenre'],
    ['targetAudience', '目标读者', 'Target readers'],
    ['totalChapters', '计划章节数', 'Planned chapters'],
    ['wordsPerChapter', '每章最少字数', 'Minimum words per chapter'],
    ['plotStructure', '故事结构', 'Story structure'],
    ['narrativePov', '叙事视角', 'Point of view'],
    ['coreOutline', '核心大纲', 'Core outline'],
    ['goldenFinger', '金手指', 'Golden finger'],
    ['needsGoldenFinger', '是否需要金手指', 'Golden finger enabled'],
    ['worldSetting', '世界观设定', 'World setting'],
    ['protagonistProfile', '主角人设', 'Protagonist profile'],
    ['writingStyle', '写作风格', 'Writing style'],
    ['globalGuidance', '写作要求', 'Writing rules'],
    ['premise', '故事前提', 'Story premise'],
    ['worldbuilding', '故事架构世界观', 'Architecture worldbuilding'],
    ['synopsis', '故事大纲', 'Story outline'],
  ]
  const changes = fields.filter(([key]) => previous[key] !== current[key])
  if (changes.length === 0) {
    return writingLanguageText(
      language,
      `项目信息修订 ${previousRevision} 到 ${currentRevision} 无更新。`,
      `Project information has no updates from revision ${previousRevision} to ${currentRevision}.`,
    )
  }
  const lines = [
    writingLanguageText(
      language,
      `项目信息从修订 ${previousRevision} 更新到 ${currentRevision}：`,
      `Project information changed from revision ${previousRevision} to ${currentRevision}:`,
    ),
  ]
  for (const [key, zh, en] of changes) {
    lines.push(`- ${label(zh, en)}: ${String(previous[key] ?? '')} → ${String(current[key] ?? '')}`)
  }
  return lines.join('\n')
}

export function formatProjectInformationProjection(
  core: ProjectCoreData,
  language: WritingLanguage,
  revision: number,
): string {
  return `${formatProjectInformationText(core, language, revision)}\n`
}
