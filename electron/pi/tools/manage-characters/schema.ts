import { Type, type Static } from 'typebox'

import { StringEnum } from '../string-enum'
import { CHARACTER_ACTIONS } from './actions'

const CharacterRoleSchema = StringEnum(
  ['protagonist', 'antagonist', 'supporting', 'minor'] as const,
  { description: 'Character role: "protagonist" (lead), "antagonist" (opposed to the protagonist; not a moral villain label), "supporting" (major supporting cast), or "minor" (minor cast). Role is separate from stance.' },
)

const CharacterStanceSchema = StringEnum(
  ['aligned', 'opposed'] as const,
  { description: 'Stance relative to the protagonist: "aligned" (same side) or "opposed" (opposite side). The protagonist is not assumed to be morally good.' },
)

const RelationshipItemSchema = Type.Object({
  target: Type.String({ description: '目标角色姓名（必须是已存在或同批创建的角色）' }),
  relation: Type.String({ description: '关系描述及戏剧张力/矛盾冲突（如：生死盟友、宿敌、师徒）' }),
})

const StateFieldsSchema = Type.Object({
  location: Type.Optional(Type.String({ description: '角色所处地理位置或场景' })),
  powerLevel: Type.Optional(Type.String({ description: '当前战力境界、修炼等级或能力阶段' })),
  physicalState: Type.Optional(Type.String({ description: '当前身体/生理状态（如：健康、左臂负伤、身中奇毒）' })),
  mentalState: Type.Optional(Type.String({ description: '当前精神/心理状态（如：沉着冷静、心急如焚、执念动摇）' })),
  keyItems: Type.Optional(Type.String({ description: '随身持有的关键法宝、道具、信物或武器装备' })),
  recentEvents: Type.Optional(Type.String({ description: '近章遭遇的重大事件、关键变故或战役' })),
  updatedAtChapter: Type.Optional(Type.Integer({ minimum: 0, description: '该状态发生于第几章（0 为全书开篇初始状态）' })),
})

const SingleCharacterPayloadSchema = Type.Object({
  name: Type.String({ description: '角色姓名（全书唯一）' }),
  role: Type.Optional(CharacterRoleSchema),
  stance: Type.Optional(CharacterStanceSchema),
  gender: Type.Optional(Type.String({ description: '性别' })),
  age: Type.Optional(Type.Union([Type.String(), Type.Number()], { description: '年龄或年龄段' })),
  appearance: Type.Optional(Type.String({ description: '外貌特征、衣着打扮与独特标志' })),
  personality: Type.Optional(Type.String({ description: '性格特征与行为偏好' })),
  background: Type.Optional(Type.String({ description: '出身背景、门派势力与过往经历' })),
  abilities: Type.Optional(Type.String({ description: '能力特长、专精功法、武器或核心技能' })),
  motivation: Type.Optional(Type.String({ description: '核心欲望、根本诉求与内在动机' })),
  arc: Type.Optional(Type.String({ description: '预期成长轨迹与角色弧光' })),
  notes: Type.Optional(Type.String({ description: '补充备忘录或暗藏伏笔' })),
  relationships: Type.Optional(Type.Array(RelationshipItemSchema, { description: '人际关系列表' })),
  currentState: Type.Optional(StateFieldsSchema),
})

export const ManageCharactersSchema = Type.Object({
  action: Type.Optional(StringEnum(CHARACTER_ACTIONS, {
    description: 'Operation action: "read" (inspect roster or character, default), "track_appearances" (trace chapter appearances), "read_knowledge" (query who knows which story facts), "update_knowledge" (record a character knowledge state), "create" (add new character), "batch_create" (add group), "update" (modify profile or state), "rename" (cascade rename), "update_relationship" (update relationship), "delete" (delete character), "repair" (rebuild roster checks from current cards, or finish legacy repair with characters).',
  })),

  // === 查询与目标定位参数 ===
  character_name: Type.Optional(Type.String({ description: '目标角色姓名（适用于 read/update/delete/rename/track_appearances）' })),
  chapter_number: Type.Optional(Type.Integer({ minimum: 0, description: '目标章节序号。read 时用于查该章节历史状态快照；track_appearances 时用于反查该章节登场角色' })),
  role: Type.Optional(CharacterRoleSchema),
  stance: Type.Optional(CharacterStanceSchema),
  keyword: Type.Optional(Type.String({ description: '模糊搜索关键词（匹配姓名、性格、背景、能力、备注等）' })),
  scope: Type.Optional(StringEnum(['all', 'profile', 'state'] as const, {
    description: 'Read scope: "all" (default), "profile", or "state".',
  })),
  limit: Type.Optional(Type.Integer({ minimum: 1, description: '返回的最大角色条目数量' })),

  // === 基础档案字段（create / update 通用） ===
  name: Type.Optional(Type.String({ description: '角色姓名（create 时为新建角色名）' })),
  gender: Type.Optional(Type.String({ description: '性别' })),
  age: Type.Optional(Type.Union([Type.String(), Type.Number()], { description: '年龄' })),
  appearance: Type.Optional(Type.String({ description: '外貌描写' })),
  personality: Type.Optional(Type.String({ description: '性格特征' })),
  background: Type.Optional(Type.String({ description: '出身背景' })),
  abilities: Type.Optional(Type.String({ description: '能力专长/境界技能' })),
  motivation: Type.Optional(Type.String({ description: '核心动机/驱动力' })),
  arc: Type.Optional(Type.String({ description: '角色弧光' })),
  notes: Type.Optional(Type.String({ description: '备忘录/伏笔' })),
  relationships: Type.Optional(Type.Array(RelationshipItemSchema, { description: '人际关系列表' })),
  currentState: Type.Optional(StateFieldsSchema),

  // === 状态增量补丁（update 专用：仅需传入变化的字段，未传字段自动从上一状态继承） ===
  state_patch: Type.Optional(StateFieldsSchema),

  // === 批量创建参数 ===
  characters: Type.Optional(Type.Array(SingleCharacterPayloadSchema, { description: '批量创建的角色列表（batch_create 专用）；旧图谱修复时也可交给 repair' })),

  // === 改名参数 ===
  original_name: Type.Optional(Type.String({ description: '原角色名（rename 专用）' })),
  new_name: Type.Optional(Type.String({ description: '新角色名（rename 专用）' })),

  // === 关系局部维护参数 ===
  source_name: Type.Optional(Type.String({ description: '关系出发角色姓名（update_relationship 专用）' })),
  target_name: Type.Optional(Type.String({ description: '关系目标角色姓名（update_relationship 专用）' })),
  relation: Type.Optional(Type.String({ description: '关系描述（update_relationship 专用）' })),
  relationship_operation: Type.Optional(StringEnum(['add', 'remove'] as const, {
    description: 'Relationship operation: "add" (add or update, default) or "remove" (delete relationship).',
  })),

  // === 知情矩阵 ===
  fact_key: Type.Optional(Type.String({ description: '故事事实标识，例如 phone_secret。read_knowledge / update_knowledge 使用' })),
  fact_summary: Type.Optional(Type.String({ description: '事实摘要，例如：顾晨持有装着本地模型的手机' })),
  knowledge_state: Type.Optional(StringEnum(['knows', 'suspects', 'unaware', 'misinformed'] as const, {
    description: '角色对该事实的知情状态：knows 知道，suspects 怀疑，unaware 不知道，misinformed 误信。',
  })),
  knowledge_evidence: Type.Optional(Type.String({ description: '知情状态的正文或设定证据' })),
  knowledge_note: Type.Optional(Type.String({ description: '知情备注' })),
  draft_id: Type.Optional(Type.Integer({ minimum: 1, description: '知情状态所依据的草稿 ID' })),
})

export type ManageCharactersParams = Static<typeof ManageCharactersSchema>

export type CharacterBatchItem = NonNullable<ManageCharactersParams['characters']>[number]
