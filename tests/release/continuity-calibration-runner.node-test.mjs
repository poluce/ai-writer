import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const CACHE_ROOT = path.join(ROOT, ".runtime", ".cache")
const RUNNER = path.join(ROOT, "scripts", "run-continuity-calibration.mjs")

// 旧的一次性 b96e102 基线校准 runner 仍会把生产源码钉在旧提交上；那种基线冻结
// 不能当作可重复的 CI 合同，因此这里只保留与源码基线无关的输入校验行为。
test("拒绝 fixtures 中的 gold 字段且不创建 output", () => {
  const scratch = path.join(CACHE_ROOT, "continuity-runner-test-" + randomUUID())
  const fixturesPath = path.join(scratch, "inputs.json")
  const modelsPath = path.join(scratch, "models.json")
  const outputPath = path.join(scratch, "prepared")
  try {
    mkdirSync(scratch)
    writeFileSync(fixturesPath, JSON.stringify({
      cases: [{
        id: "forbidden-gold",
        gold: { conclusion: "conflict" },
        packet: {
          authorRequirements: "检查。",
          sources: [],
          chapter: { id: "chapter", text: "正文。" },
        },
      }],
    }))
    writeFileSync(modelsPath, JSON.stringify([{
      provider: "siliconflow",
      protocol: "openai",
      modelName: "deepseek-ai/DeepSeek-V4-Flash",
      apiKey: "test-only",
      baseUrl: "https://api.siliconflow.cn/v1",
    }]))
    const result = spawnSync(process.execPath, [
      RUNNER,
      "--fixtures", fixturesPath,
      "--models-source", modelsPath,
      "--output", outputPath,
    ], { encoding: "utf8", windowsHide: true })
    assert.notEqual(result.status, 0)
    assert.equal(existsSync(outputPath), false)
  } finally {
    assert.equal(path.dirname(path.resolve(scratch)), CACHE_ROOT)
    rmSync(scratch, { recursive: true, force: true })
  }
})
