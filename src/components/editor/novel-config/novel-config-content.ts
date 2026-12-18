import type { GeneratableField } from '../../../shared/novel-config-generation'

/** 正文可编辑字段：六个可生成字段加上仅支持手写的参考作品。 */
export type ProseFieldKey = GeneratableField | 'referenceWorks'

export const GENRES: readonly string[] = ['玄幻', '仙侠', '都市', '科幻', '历史', '军事', '游戏', '末世', '悬疑', '灵异', '言情', '古言', '现言', '奇幻', '武侠', '轻小说', '同人', '职场']

export const AUTO_SAVE_DELAY_MS = 700
export const DEFAULT_TOTAL_CHAPTERS = 100
export const DEFAULT_WORDS_PER_CHAPTER = 3000
export const MIN_TOTAL_CHAPTERS = 1
export const MIN_WORDS_PER_CHAPTER = 100

export const DISCIPLINE_SECTION_ID = 'novel-settings-discipline'

export const NOVEL_CONFIG_FIELD_IDS: Record<ProseFieldKey, string> = {
  coreOutline: 'novel-settings-core',
  worldSetting: 'novel-settings-world',
  goldenFinger: 'novel-settings-golden',
  protagonistProfile: 'novel-settings-protagonist',
  globalGuidance: 'novel-settings-global',
  writingStyle: 'novel-settings-style',
  referenceWorks: 'novel-settings-reference',
}

export const EMPTY_COPY: Record<ProseFieldKey, readonly [string, string, string, string]> = {
  coreOutline: [
    '还没有核心大纲。',
    '用一两句话写清楚：主角想要什么、什么挡着他、失败会失去什么。也可以让 AI 从作品坐标开始。',
    'No core outline yet.',
    'Write what the protagonist wants, what blocks them, and what failure costs. You can also start from the project coordinates.',
  ],
  worldSetting: [
    '这个世界还没有规则。',
    '时代、地点、力量的运行方式、仙门与凡人的关系，都还没有落笔。',
    'This world has no rules yet.',
    'The era, places, how power works, and the relationship between sects and ordinary people are still unwritten.',
  ],
  goldenFinger: [
    '还没有核心卖点。',
    '说明来源、机制、限制与代价，让它在世界规则里制造冲突，而不是万能答案。',
    'No core story engine yet.',
    'Define its origin, mechanism, limits, and cost so it creates conflict inside the world instead of solving everything.',
  ],
  protagonistProfile: [
    '主角还是一张白纸。',
    '性格、背景、目标、弱点，以及成长弧的起点和方向。',
    'The protagonist is still a blank page.',
    'Personality, backstory, goal, weakness, and the starting point of their arc.',
  ],
  globalGuidance: [
    '还没有跨章规则。',
    '写几条长期有效的写作纪律，例如每章必须留下什么、什么代价不能省。',
    'No cross-chapter rules yet.',
    'Add a few stable rules, such as what every chapter must leave behind or which costs cannot be skipped.',
  ],
  writingStyle: [
    '还没有文风配置。',
    '节奏、场景切换、描写密度、对话和用词，都可以在这里约束。',
    'No writing-style guide yet.',
    'Constrain pacing, scene transitions, descriptive density, dialogue, and diction here.',
  ],
  referenceWorks: [
    '还没有参考作品。',
    '用于约束文风与结构，不会直接喂给写作模型。',
    'No reference works yet.',
    'Used to constrain style and structure; they are not fed directly to the writing model.',
  ],
}

export const FIELD_META: Record<ProseFieldKey, {
  title: readonly [string, string]
  meta: readonly [string, string]
}> = {
  coreOutline: { title: ['核心大纲', 'Core outline'], meta: ['核心大纲', 'Core outline'] },
  worldSetting: { title: ['世界观 / 初始设定', 'World / initial setting'], meta: ['世界观', 'World'] },
  goldenFinger: { title: ['金手指 / 核心卖点', 'Protagonist advantage / core hook'], meta: ['金手指', 'Advantage'] },
  protagonistProfile: { title: ['主角人设', 'Protagonist profile'], meta: ['主角人设', 'Protagonist'] },
  globalGuidance: { title: ['全局写作要求', 'Global writing guidance'], meta: ['全局写作要求', 'Global guidance'] },
  writingStyle: { title: ['文风配置', 'Writing style'], meta: ['文风配置', 'Writing style'] },
  referenceWorks: { title: ['参考作品', 'Reference works'], meta: ['参考作品', 'Reference works'] },
}
