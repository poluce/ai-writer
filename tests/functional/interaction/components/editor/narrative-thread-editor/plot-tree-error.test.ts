import { describe, expect, it } from 'vitest'

import {
  plotTreeErrorMessage,
  plotTreeFailureLogMessage,
  resolvePlotTreeFailureCode,
  type LocaleText,
} from '../../../../../../src/components/editor/narrative-thread-editor/plot-tree-error'
import {
  PlotTreeGenerationError,
  PlotTreeIncompleteError,
  PlotTreeInputLimitError,
  PlotTreeResponseError,
  PlotTreeSourceError,
  PlotTreeSourceLimitError,
} from '../../../../../../src/services/plot-tree-generator'

const textZh: LocaleText = zhCNText => zhCNText
const textEn: LocaleText = (_zhCNText, enUSText) => enUSText
const fallback: [zh: string, en: string] = ['回退中文', 'Fallback English']

describe('plot-tree error helpers', () => {
  it('localizes a model generation failure without exposing internal details', () => {
    const error = new PlotTreeGenerationError('PROVIDER_REQUEST_FAILED')
    expect(plotTreeErrorMessage(error, textZh, fallback)).toBe('剧情总览模型请求失败，旧快照保持不变，请检查模型连接后重试。')
    expect(plotTreeErrorMessage(error, textEn, fallback)).toBe('The plot-tree model request failed; the previous snapshot remains unchanged. Check the model connection and try again.')
  })

  it('distinguishes unparseable JSON from an invalid contract and never exposes model output', () => {
    const invalidJson = new PlotTreeResponseError('invalid_json', 'PRIVATE_MODEL_OUTPUT')
    const invalidContract = new PlotTreeResponseError('invalid_contract', 'PRIVATE_MODEL_OUTPUT')

    const zhJson = plotTreeErrorMessage(invalidJson, textZh, fallback)
    const enJson = plotTreeErrorMessage(invalidJson, textEn, fallback)
    const zhContract = plotTreeErrorMessage(invalidContract, textZh, fallback)
    const enContract = plotTreeErrorMessage(invalidContract, textEn, fallback)

    expect(zhJson).toBe('模型未返回可解析的剧情总览 JSON，旧快照保持不变。')
    expect(enJson).toBe('The model did not return parseable plot-tree JSON; the previous snapshot remains unchanged.')
    expect(zhContract).toBe('模型返回的剧情总览结构或来源引用无效，旧快照保持不变。')
    expect(enContract).toBe('The model returned an invalid plot-tree structure or source reference; the previous snapshot remains unchanged.')
    for (const message of [zhJson, enJson, zhContract, enContract]) {
      expect(message).not.toContain('PRIVATE_MODEL_OUTPUT')
    }
  })

  it('explains source and input limits with the actual ceiling', () => {
    const sourceLimit = new PlotTreeSourceLimitError(200)
    expect(plotTreeErrorMessage(sourceLimit, textZh, fallback)).toBe('剧情总览完整来源上限为 200 个章节；本次未调用模型，旧快照保持不变。')
    expect(plotTreeErrorMessage(sourceLimit, textEn, fallback)).toBe('The complete plot-tree source limit is 200 chapters; the model was not called and the previous snapshot remains unchanged.')

    const inputLimit = new PlotTreeInputLimitError(220_000)
    expect(plotTreeErrorMessage(inputLimit, textZh, fallback)).toBe('压缩后的剧情资料仍超过安全上下文上限；本次未调用模型，旧快照保持不变。请缩短资料后重试。')
    expect(plotTreeErrorMessage(inputLimit, textEn, fallback)).toBe('The compacted plot sources still exceed the safe context limit; the model was not called and the previous snapshot remains unchanged. Shorten the sources and try again.')
  })

  it('asks for usable sources when generation has no event source', () => {
    expect(plotTreeErrorMessage(new PlotTreeSourceError(), textZh, fallback)).toBe('请先添加章节细纲、定稿或伏笔线索，再生成剧情总览。')
    expect(plotTreeErrorMessage(new PlotTreeSourceError(), textEn, fallback)).toBe('Add a chapter blueprint, finalized chapter, or narrative thread before generating a plot tree.')
  })

  it.each([
    '无效', '不存在', '不匹配', '超出轨道章节范围', '重复', '不能有父轨道', '必须归属一条主线', '必须是现有主线', '缺少来源引用',
  ] as const)('maps snapshot validation ending "%s" to the safe invalid-snapshot message', (ending) => {
    const error = new Error(`剧情树轨道${ending}`)
    const message = plotTreeErrorMessage(error, textZh, fallback)
    expect(message).toBe('剧情总览快照无效。')
    expect(message).not.toContain('剧情树轨道')
    expect(plotTreeErrorMessage(new Error(`Error: 剧情树轨道${ending}`), textEn, fallback)).toBe('The plot-tree snapshot is invalid.')
  })

  it('maps known save/clear/source-change failures and raw Error prefixes', () => {
    expect(plotTreeErrorMessage(new Error('Error: 剧情树快照保存失败'), textZh, fallback)).toBe('无法保存剧情总览。')
    expect(plotTreeErrorMessage(new Error('剧情树快照保存失败'), textEn, fallback)).toBe('Could not save the plot tree.')
    expect(plotTreeErrorMessage(new Error('Error: 剧情树快照清除失败'), textZh, fallback)).toBe('无法清除剧情总览。')
    expect(plotTreeErrorMessage(new Error('剧情树快照清除失败'), textEn, fallback)).toBe('Could not clear the plot tree.')
    expect(plotTreeErrorMessage('Error: 项目数据库未打开', textZh, fallback)).toBe('回退中文')
    expect(plotTreeErrorMessage(new Error('项目配置不存在'), textEn, fallback)).toBe('Fallback English')
  })

  it('localizes the stale-source rejection in either stored message language', () => {
    const zhMessage = '剧情资料在生成期间已更新，本次结果未保存，请重新生成。'
    const enMessage = 'Plot sources changed during generation. This result was not saved; generate it again.'
    for (const raw of [zhMessage, enMessage, `Error: ${zhMessage}`, `Error: ${enMessage}`]) {
      expect(plotTreeErrorMessage(new Error(raw), textZh, fallback)).toBe(zhMessage)
      expect(plotTreeErrorMessage(new Error(raw), textEn, fallback)).toBe(enMessage)
    }
  })

  it('keeps the caller fallback for unknown errors, unexpected values and unhandled raw messages', () => {
    expect(plotTreeErrorMessage(new Error('PRIVATE_PROJECT_CONTENT'), textZh, fallback)).toBe('回退中文')
    expect(plotTreeErrorMessage(new Error('PRIVATE_PROJECT_CONTENT'), textEn, fallback)).toBe('Fallback English')
    expect(plotTreeErrorMessage('PRIVATE_PROJECT_CONTENT', textZh, fallback)).toBe('回退中文')
    expect(plotTreeErrorMessage({ message: 'PRIVATE_PROJECT_CONTENT' }, textEn, fallback)).toBe('Fallback English')
    expect(plotTreeErrorMessage(null, textZh, fallback)).toBe('回退中文')
    expect(plotTreeErrorMessage(undefined, textEn, fallback)).toBe('Fallback English')
    expect(plotTreeErrorMessage(new Error('剧情树轨道有未知问题'), textZh, fallback)).toBe('回退中文')
    const message = plotTreeErrorMessage(new Error('PRIVATE_PROJECT_CONTENT'), textZh, fallback)
    expect(message).not.toContain('PRIVATE_PROJECT_CONTENT')
  })

  it.each([
    ['length', '剧情总览输出达到模型最大长度，结果未保存，请提高最大输出 Tokens 或缩短项目资料。', 'Plot-tree output reached the model maximum output length and was not saved. Increase maximum output tokens or shorten the project sources.'],
    ['content_filter', '剧情总览输出因内容限制未完成，结果未保存。', 'Plot-tree output was stopped by the content policy and was not saved.'],
    ['cancelled', '剧情总览生成已取消，结果未保存。', 'Plot-tree generation was cancelled and the result was not saved.'],
    ['error', '剧情总览生成未正常完成，结果未保存。', 'Plot-tree generation did not complete normally and the result was not saved.'],
    ['unknown', '剧情总览生成未正常完成，结果未保存。', 'Plot-tree generation did not complete normally and the result was not saved.'],
  ] as const)('explains an incomplete generation with finish reason %s', (finishReason, zhExpected, enExpected) => {
    const error = new PlotTreeIncompleteError('zh-CN', finishReason)
    expect(plotTreeErrorMessage(error, textZh, fallback)).toBe(zhExpected)
    expect(plotTreeErrorMessage(error, textEn, fallback)).toBe(enExpected)
  })

  it('resolves only safe workflow-log failure codes', () => {
    expect(resolvePlotTreeFailureCode(new PlotTreeGenerationError('PROVIDER_REQUEST_FAILED'))).toBe('PROVIDER_REQUEST_FAILED')
    expect(resolvePlotTreeFailureCode(new PlotTreeResponseError('invalid_json', 'PRIVATE'))).toBe('invalid_json')
    expect(resolvePlotTreeFailureCode(new PlotTreeResponseError('invalid_contract', 'PRIVATE'))).toBe('invalid_contract')
    expect(resolvePlotTreeFailureCode(new PlotTreeIncompleteError('zh-CN', 'length'))).toBe('length')
    expect(resolvePlotTreeFailureCode(new PlotTreeIncompleteError('zh-CN', 'content_filter'))).toBeNull()
    expect(resolvePlotTreeFailureCode(new PlotTreeIncompleteError('zh-CN', 'cancelled'))).toBeNull()
    expect(resolvePlotTreeFailureCode(new PlotTreeIncompleteError('zh-CN', 'error'))).toBeNull()
    expect(resolvePlotTreeFailureCode(new Error('剧情树轨道无效'))).toBeNull()
    expect(resolvePlotTreeFailureCode('PRIVATE_PROJECT_CONTENT')).toBeNull()
    expect(resolvePlotTreeFailureCode(null)).toBeNull()
  })

  it('formats the workflow-log line in the locale frozen at generation start', () => {
    expect(plotTreeFailureLogMessage('save_failed', textZh)).toBe('剧情总览生成失败（错误码：save_failed）。')
    expect(plotTreeFailureLogMessage('save_failed', textEn)).toBe('Plot-tree generation failed (error code: save_failed).')
    expect(plotTreeFailureLogMessage('sources_changed', textZh)).toBe('剧情总览生成失败（错误码：sources_changed）。')
    expect(plotTreeFailureLogMessage('PROVIDER_REQUEST_FAILED', textEn)).toBe('Plot-tree generation failed (error code: PROVIDER_REQUEST_FAILED).')
  })
})
