# 写作助手工具清单（主进程 Pi Agent）

模型实际能调用的工具只有一份实现：领域工具 `electron/pi/tools/*` 由
`electron/pi/tool-builder.ts:buildAgentTools()` 组装；Pi harness 自带的执行工具
（`read` / `write` / `edit` / `bash`，`electron/pi/execution-tools.ts:buildExecutionTools()`）
由 `AgentSession.create` 在有执行环境时挂上（架构 ADR 0009）。
渲染层不再拥有第二份工具实现（历史遗留的 `src/services/agent/tools/*.tool.ts` 已删除）。

## 工具与数据来源

| 工具 | 作用 | 数据来源 | 需确认 |
| --- | --- | --- | --- |
| `read_project_information` | 设定正文入口：名称、类型、读者、章节规模、结构、视角、作品设定正文、写作要求、文风，以及故事架构的前提、世界观与大纲。默认全文；`since_revision` 读差异 | `ProjectCoreRepository` | 否 |
| `read_project_state` | 进度总览：`sections` 选 config / progress / recent_notes / blueprints（默认全部） | `ProjectCoreRepository` + `BlueprintRepository` + `DraftRepository` | 否 |
| `read_architecture` | 故事前提 / 世界观 / 情节大纲，`section` 可选其一 | `ProjectCoreRepository` | 否 |
| `read_characters` | 权威角色名单：列表或单角色资料 + `currentState` | `CharacterRosterRepository.read()` | 否 |
| `read_blueprint` | 单章蓝图（`chapter_number` 必填） | `BlueprintRepository` | 否 |
| `read_drafts` | 某章草稿正文与版本 | `DraftRepository` | 否 |
| `read_file` | 项目目录里用户自己的文本文件 | 安全文件系统能力 | 否 |
| `search_knowledge` | 知识库语义检索 | `knowledgeBaseLoader` + embedding 配置 | 否 |
| `manage_knowledge_base` | 知识库检索 / 列表 / 存入 / 删除 / 统计 | `knowledgeBaseLoader` + embedding 配置 | 写入需确认 |
| `manage_skills` | 写作 Skill 的唯一入口：list / load / create / update / delete / inspect / install | 技能目录 + `writing-skill-service` | 写入需确认 |
| `read`（harness） | 读执行环境内的文件 | `ConfinedExecutionEnv`（项目根 / 助手 workspace） | 否 |
| `write` / `edit`（harness） | 覆盖写、按唯一原文精确替换 | 同上；走安全文件系统原子写与提交态语义 | 是 |
| `bash`（harness） | 在固定 cwd 执行命令（默认 120s 超时） | 同上；写行为不在提交态保护内 | 是 |
| `replace_draft_excerpt` | 按唯一原文精确替换草稿片段 | `DraftRepository` | 是 |
| `open_editor` | 打开内置页面（config/blueprints/characters/architecture/synopsis/world-map/narrative-threads/knowledge/manuscripts）、章节草稿或只读查看项目文件；等待渲染层回执 | 渲染层动作 | 否 |
| `operate_app` | 仅主助手：列出稳定界面目标，或打开/点击左侧栏、项目树、设置分类、底部面板、助手切换、作品设定目录、新建项目/导出对话框。只改变界面，不替代领域写入 | 渲染层动作 + `src/shared/ui-targets.ts` | 仅破坏性目标（删除项目、清除生成内容、退出应用） |
| `annotate_app` | 仅主助手：在稳定界面目标旁显示临时标注，或打开指定章节草稿并标注指定段落；可清除标注。不改正文，不写作者批注 | 渲染层动作 + 草稿段落定位 | 否 |
| `manage_review_reports` | 审稿报告生命周期（非破坏性）：list 列出报告元数据、close 关闭主工作区里的报告 Tab | `ReviewRepository.listSummaries` + 渲染层动作 | 否 |
| `delete_review_report` | 永久删除一份审稿报告（不可撤销，解除修订溯源；待修稿引用时拒绝） | `ReviewRepository.deleteById` + 渲染层动作 | **是（任何执行模式）** |
| `novel_config` | 读取或直接填充修改小说配置各个字段（大纲/世界观/金手指/人设等）；设定读写仍走此工具 | `ProjectCoreRepository` | 是（修改时） |
| `story_architecture` | 读取故事前提、世界观与故事大纲。架构助手只能改前提和世界观；细纲助手只能改故事大纲；主助手可改全部 | `ProjectCoreRepository` | 是（修改时） |
| `propose_chapter_blueprint` | 章节细纲全生命周期：单章/批量新建、字段/段落替换、范围/全书导出与删除 | `BlueprintRepository` | 计划模式需确认 / 写作模式自动执行 |
| `manage_assistant_models` | 主助手查看或更换各助手使用的生成模型；架构与细纲共用 planning 模型 | `~/.vela/models.json` + `config.json` 的 `taskModelRouting` | set 需确认（任何执行模式） |
| `delegate_to_assistant` | 向架构/细纲/写作/审稿助手派发任务，送出后立即返回；可选 `model_id` 指定本次模型 | 目标助手独立会话 | 是 |
| `report_to_lead` | 仅架构/细纲/写作/审稿助手：随时给主助手发消息。不调用则主助手收不到。有委派记录时送回那位主助手，否则送到当前项目最近的主助手会话 | 主助手会话队列 | 否 |

| `mcp__<server>__<tool>` | 已连接 MCP 服务提供的工具 | MCP manager | 由 MCP 决定 |

## 设计规则（改工具前先读）

1. **进度总览只有一个入口**：`read_project_state`。章节进度、蓝图清单、近章要点都是它的 `sections`，
   不要再为「看看项目到哪了」新增工具。设定正文入口是 `read_project_information`；`novel_config` 继续负责读写设定。
2. **角色只有一个来源**：`read_characters`（结构化名单 + `currentState`）。
   `read_architecture` 不返回角色图谱；旧 `characters` 表只作为迁移证据由仓库层维护。
3. **数据库事实不是文件**：novel config / 蓝图 / 草稿 / 架构 / 大纲都存 SQLite。
   `read_file`、`write_file` 只用于用户自己的物理文件，包括项目根规则文档（中文 `规则文档.md`，英文 `Rules Document.md`）。规则文档的非空正文默认进入系统提示，助手仍可用 `read_file` 再读。`write_file` 会拒绝保留语义文件名
   （见 `src/services/project-fact-targets.ts`）。
4. **内置页面不读盘**：`open_editor` 的数据库型目标直接让渲染层打开内置编辑器，
   只有 `target: 'file'` 才读取物理文件。打开、操作界面与标注都要等渲染层回执。
   界面目标使用稳定 ID，不靠截图像素点击。
5. **结构化提案只有一份校验实现**：`src/shared/domain-proposals.ts`。
   主进程用它校验并落库，确认卡片用同一份函数计算差异；不要再写第二套字段白名单。
6. **确认语义按工具划分**：只读工具自动执行；写入与外部副作用工具必须列入
   `confirmationToolNames()`（`tests/functional/services/electron/pi/tool-builder.test.ts` 会锁住这份名单）。
7. **写入只有一套语义**（架构 ADR 0009）：`write_file` 与 harness 的 `write` / `edit` 都走安全文件系统的
   原子写；提交态未知时都终止本轮，避免模型自动重写。`bash` 只能靠确认卡把关。
8. **配置与采样参数只有一个策略源**：`resolveGenerationParameters()` + `resolveReasoningPolicy()`。
   两条轨道（助手对话 / 工作流单发）都必须从这里取参数，不要在调用点各写一份。

9. **写入前的源信息新鲜度守卫（C 方案）**：`electron/pi/source-freshness.ts` 在每回合内登记
   被追踪读取工具（`read_blueprint`、`read_architecture`、`read_continuity_facts`、
   `read_narrative_threads`、`read_project_state`、`read_file`、`manage_characters` 与
   `manage_drafts` 的读取动作）的输出指纹；写作助手执行 `manage_drafts` 的 `write` /
   `replace_excerpt` 之前，守卫会重新执行这些读取并比对当前状态——目标章蓝图没读过、或
   读过的任一源信息在读取后被改过，就直接拒绝写入并返回「该重新读什么」，草稿一字不动。
   写入成功后会刷新基线（助手自己造成的变更不算外部变更）。
   新增读取工具若要参与守卫，同时加进 `SOURCE_FRESHNESS_TRACKED_READS`；
   不要把语义检索（`search_knowledge`）加进去：它的结果依赖 embedding 服务与模型状态，
   无法用重放文本比对。
10. **每个工具结果开头都带 `<system_context>`**：有监听更新时写入更新提醒，没有更新时写「无」。
    包裹由 `src/shared/system-context.ts` 统一生成，不要在会话或单个工具里另写一套标签。
11. **报错必须带具体原因，并且能被别的工具继续处理**：每个工具的失败回执都要写明真实失败条件，
    例如缺了哪个参数、哪条记录不存在、当前可用值是什么、底层返回了什么、哪项校验没通过。
    不要只写“失败”“不可用”。错误文案只陈述事实，不要追加“下一步”或脚本化操作指令。
    任何一个工具报错后，助手都必须还能调用别的工具继续调查或修复该失败条件。
    新增或修改工具时，同步确认对应的读取、列表或修复动作能处理这类失败，不能留下只能报错、
    没有后续工具可走的死胡同。

## 技能（Skill）与工具的关系

Skill 不作为工具暴露给模型，也**不注册进 harness 的资源表**（架构 ADR 0009 与 ADR 0010：`resources.skills` 的
唯一消费入口 `lane.skill()` 无人调用，同一份正文不再留第二份副本）。
`/技能名` 由 `src/stores/agent-store.ts` 把 Skill 正文注入该轮用户消息。
工作流不再冻结或注入阶段绑定 Skill。
模型看到的技能清单来自系统提示词（Pi 的 `formatSkillsForSystemPrompt`，见
`electron/pi/agent-system-prompt.ts`），正文按需用 `manage_skills`（action: `"load"`）直读磁盘。
渲染层的 `toolRegistry` 只服务界面与 MCP 记账，模型工具表始终来自主进程
`electron/pi/tool-builder.ts:buildAgentTools()`，两边不要互相假设。

## 相关测试

- `tests/functional/services/electron/pi/tool-builder.test.ts` — 工具清单、英文描述、确认名单。
- `tests/functional/services/electron/pi/tools/*` — 每个工具的输入输出契约。
- `tests/functional/services/shared/domain-proposals.test.ts` — 提案校验与差异计算。
