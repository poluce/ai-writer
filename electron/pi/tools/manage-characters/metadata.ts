export const MANAGE_CHARACTERS_TOOL_NAME = 'manage_characters'
export const MANAGE_CHARACTERS_TOOL_LABEL = 'Manage Characters'

export function describeManageCharactersTool(readOnly: boolean, isEn: boolean): string {
  if (readOnly) {
    return isEn
      ? 'Read-only character roster tool: query character lists, profiles, chapter-level historical state snapshots, and chapter appearances. This assistant cannot modify characters.'
      : '只读人物工具：查询全书人物名单、单人档案、章节时间线的历史身心状态快照与出场章节轨迹。本助手不能修改角色数据。'
  }
  return isEn
    ? 'All-in-one Character Management Tool: supports querying character lists, profiles, and chapter-level historical state snapshots; tracking chapter appearances and continuity; creating single or batch characters (sects/factions); partial profile and delta state updates with auto-inheritance; project-wide cascading renames; fine-grained relationship maintenance; and safe deletions. When discussing characters with the author, use this tool to query, create, patch, advance states, or cascade renames instead of only describing changes in chat.'
    : '全功能人物中枢工具：支持全书人物多维查询、单人档案、以及基于章节时间线的历史身心状态快照回溯；支持角色出场章节轨迹追踪与章节在场阵容反查；支持单角色建档与宗门/阵营群像批量建档；支持档案局部修改与状态增量Patch继承（未提供字段自动从前文继承）；支持全工程级联改名（自动同步更新关系网与所有章节蓝图）；支持人际关系网细粒度微调与安全删除。与作者讨论人物时，直接用本工具查询、建档、局部修改、推进状态或级联改名，不要在对话里只给建议而不落盘。'
}
