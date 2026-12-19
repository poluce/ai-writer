# 架构测试（Architecture Tests）

本目录是产品架构的可执行基线：**这些测试通过，表示当前架构不变量没有被改变**。功能开发应在
这些边界内新增或调整功能，而不是为了功能方便修改这里。

## 目录

- `system/`：整个应用的架构不变量。
  - `layering.test.ts`：R1–R5，层间依赖方向、主进程运行时闭包隔离、shared/electron 与全图无环。
  - `coupling.test.ts`：R6–R11，服务/store/IPC/数据库/UI 的耦合约束与只减不增的 ratchet。
- `modules/`：各模块自己的边界。
  - `renderer.test.ts`：渲染层不得进入主进程实现；application/stores/services/clients/shared 的相互边界；只有 domain clients 可导入 `ipc-client`。
  - `ui.test.ts`：组件不得直连 locale-store / event-bus；`components/ui` 纯展示；组件 i18n 适配器保持薄。
  - `main-process.test.ts`：主进程只引用登记的渲染层纯契约/纯辅助；repositories 留在数据层；Pi/controllers/services 不反向依赖上层入口。
- `helpers/`：AST 依赖图、耦合 ratchet 基线等只服务架构测试的支持代码。

## 什么算架构变化

架构测试只检查**模块边界和依赖方向**，不检查具体业务逻辑、界面文案、函数命名或 JSX 写法。

- 在已有边界内新增页面、服务、工具、store、repository、测试或重构内部实现：不需要改架构测试，只需补对应功能测试。
- 需要新增跨层依赖、让主进程引用新的渲染层模块、让纯展示组件访问状态、放宽 ratchet 或修改分层：这是架构决定，必须先更新 ADR 并明确修改这里的规则/登记项，且不能借改测试让违规依赖通过。
- 不要向 ratchet 基线添加条目；只有已知剩余项被消除时才能收缩基线。
- 不要为了通过架构测试改动业务实现细节；如果一条规则无法表达为依赖方向，它不属于架构测试，应放到对应的功能测试。

## 运行

```powershell
pnpm test -- tests/architecture
```

架构测试使用 Node 套件即可完成，不需要浏览器或真实 Electron。
