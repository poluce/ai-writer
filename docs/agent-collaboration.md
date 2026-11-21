# Agent 协作约定

本文件合并了领域文档、Issue tracker 与 triage 标签三部分约定；根目录 `AGENTS.md` 仍是代码与架构规范的总纲。

## 领域文档与决策

本仓库采用单一、可发布的领域词汇表，并允许本机 Agent 上下文做不冲突的补充。

探索前读取：

- [`docs/product-domain.md`](product-domain.md)：稳定产品术语、事实源和边界，是代码、规格与 Issue 的公共词汇来源。
- 根目录 `CONTEXT.md`：可选的本机 Agent 补充。该文件按仓库卫生规则保持忽略，不得作为公共链接目标，也不得覆盖公共词汇表或 ADR。
- [`docs/adr/`](adr/)：难以逆转、具有真实取舍且未来读者可能无法从代码理解的架构决定。
- [`docs/README.md`](README.md)：可发布文档的权威层级、生命周期和导航。

文件不存在时可以继续工作；只有在领域术语或架构决定真正形成时，才由 `domain-modeling` 创建。

使用规则：

- Issue、规格、测试和代码中的领域概念应优先使用 `docs/product-domain.md` 定义的名称。
- 公共词汇表和本机 `CONTEXT.md` 只保存术语及其边界，不保存实现步骤、临时计划或测试清单。
- 需要公开保留的稳定边界写入 ADR；面向用户的行为同步到中英文 README，不能只引用本机 `CONTEXT.md`。
- 如果实现方案与现有 ADR 冲突，必须明确指出并先更新或取代该 ADR。
- 新 ADR 按系统架构与业务功能分类放置于 `docs/adr/architecture/` 或 `docs/adr/features/`，使用连续编号。

## Issue tracker：GitHub

本仓库的规格、PRD 与实施任务使用 GitHub Issues 管理，所有操作默认通过 `gh` CLI 或已连接的 GitHub 工具完成。

- 创建、读取、评论、加标签和关闭任务时，以 `poluce/ai-writer` 为目标仓库。
- 当工程 Skill 要求“发布到 issue tracker”时，创建 GitHub Issue；要求“读取 ticket”时，读取对应 Issue 的正文、评论和标签。
- GitHub PR 不作为外部需求分流入口；只有用户明确指定的 PR 才进入审查流程。
- 规格 Issue 不因拆分实施 tickets 而自动关闭或改写。
- 实施 ticket 使用正文中的 `Blocked by` 记录依赖；GitHub 原生 issue dependency 可用时，同时写入原生依赖关系。

发布与合并：

- 源码、规格与工作流配置通过普通 Git 提交发布。
- 安装包、更新元数据和其他大体积构建产物不得提交到 Git 或 Git LFS。
- “仅测试云端构建”产生的安装包只能作为 GitHub Actions Artifact 保存，不得自动创建或修改 Release。

## Triage 标签

| Matt 角色 | GitHub 标签 | 含义 |
| --- | --- | --- |
| `needs-triage` | `needs-triage` | 等待维护者评估 |
| `needs-info` | `needs-info` | 等待报告者补充信息 |
| `ready-for-agent` | `ready-for-agent` | 已具备可由 Agent 实施的完整说明 |
| `ready-for-human` | `ready-for-human` | 必须由人工完成或确认 |
| `wontfix` | `wontfix` | 不纳入实现 |

每个已完成 triage 的 Issue 应同时具有一个类别标签（`bug` 或 `enhancement`）和一个状态标签。不得同时保留多个状态标签。
