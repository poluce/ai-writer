export const MANAGE_CHARACTERS_TOOL_NAME = 'manage_characters'
export const MANAGE_CHARACTERS_TOOL_LABEL = 'Manage Characters'

export function describeManageCharactersTool(readOnly: boolean, isEn: boolean): string {
  if (readOnly) {
    return isEn
      ? 'Read-only character roster tool: query character lists, profiles, roles, stance relative to the protagonist, chapter-level historical state snapshots, chapter appearances, and the knowledge matrix of who knows which story facts. This assistant cannot modify characters.'
      : '只读人物工具：查询全书人物名单、单人档案、定位、相对主角的立场、章节时间线的历史身心状态快照、出场章节轨迹，以及谁知道哪条故事事实的知情矩阵。读取结果会写明名单状态。本助手不能修改角色数据。'
  }
  return isEn
    ? 'All-in-one Character Management Tool: query profiles, states, appearances, and the knowledge matrix; create or update characters; record who knows, suspects, or misunderstands each story fact; cascade renames; maintain relationships; and delete characters. When discussing characters with the author, use this tool instead of only describing changes in chat.'
    : '全功能人物中枢工具：支持查询档案、状态、出场轨迹与知情矩阵；支持建档、改档、登记谁知道/怀疑/误信哪条故事事实；支持级联改名、关系维护与安全删除。名单校验失配时，先 read 查看状态，再 repair 按当前角色卡重建，然后重试写入。与作者讨论人物时，直接用本工具落盘，不要只在对话里给建议。'
}
