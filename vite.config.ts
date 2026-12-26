import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'vite-plugin-electron/simple';
import electronRenderer from 'vite-plugin-electron-renderer';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

// ESM 中不存在 __dirname，需要用 import.meta.url 来模拟
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 从 package.json 读取版本号，构建时注入到前端
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));

// https://vitejs.dev/config/
export default defineConfig({
  // BrowserWindow.loadFile() serves the renderer through file://.  Keep public
  // and bundled asset URLs relative to dist/ rather than the filesystem root.
  base: './',
  plugins: [tailwindcss(), react(), electron({
    main: {
      // Shortcut of `build.lib.entry`.
      entry: 'electron/main.ts',
      vite: {
        build: {
          // 主进程产物为 ESM（package.json `"type":"module"` + Vite 8/Rolldown 下
          // 该库构建默认输出 ESM）；CJS-only 的 better-sqlite3 在源码内经
          // createRequire(import.meta.url) 加载，无需 CommonJS 输出。
          // Vite 8 使用 rolldownOptions；与插件默认配置使用同一个键才能正确合并
          // external，否则外部化的原生模块会被打进产物。
          rolldownOptions: {
            external: [
              'better-sqlite3',
              '@lancedb/lancedb',
              // Pi 是 ESM-only（exports 只有 "import"），主进程产物同为 ESM，
              // 故走 external + 静态 import（P0 打包结论：不打包、不切格式）。
              /^@earendil-works\/(pi-(ai|agent-core|durable|schema|telemetry|codemode|images)|chord)(\/|$)/,
              // MCP SDK 依赖 CJS `cross-spawn`，打进 ESM 主进程会变成
              // `__require("child_process")` 并在启动时炸掉。
              /^@modelcontextprotocol\/sdk(\/|$)/,
            ]
          }
        }
      }
    },
    preload: {
      // Shortcut of `build.rollupOptions.input`.
      // Preload scripts may contain Web assets, so use the `build.rollupOptions.input` instead `build.lib.entry`.
      input: path.join(__dirname, 'electron/preload.ts')
    }
  }), process.env.NODE_ENV !== 'test' && electronRenderer()],
  publicDir: 'public',
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    watch: {
      // 编辑工具与冒烟脚本的临时目录在 Windows 上会被短暂锁定；watcher 一旦
      // 扫到会以 EBUSY 直接终止 dev server，因此整目录忽略。本地 worktree
      // 不是当前项目源码，其构建产物被其他进程占用时同样会触发该问题。
      ignored: ['**/docs/**', '**/.runtime/**', '**/*.tmpdir/**', '**/.agents/**', '**/.worktrees/**']
    }
  },
  define: {
    // 构建时将 package.json 版本注入为全局常量，避免 StatusBar 硬编码版本号
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  optimizeDeps: {
    entries: ['index.html', 'src/**/*.{ts,tsx}']
  },
  test: {
    // 全部测试集中在 tests/；Node 套件只发现 *.test.ts / *.test.tsx。
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    // Test copy must not follow the operating-system locale of a CI runner.
    setupFiles: [
      'tests/setup-vela-home.ts',
      'tests/setup-locale.ts',
      'tests/setup-better-sqlite3.ts',
      'tests/setup-renderer-services.ts',
    ],
    alias: {
      // Node 套件走旁路 .node，不覆盖 Electron 用的 build/Release。
      'better-sqlite3': path.resolve(__dirname, 'scripts/better-sqlite3-node.cjs'),
    },
    // 本地历史 worktree 和 pnpm 缓存可能包含旧版本测试；它们不是当前项目源码。
    exclude: [
      ...configDefaults.exclude,
      '**/.worktrees/**',
      // 本仓库把历史分支 worktree 放在 .agents/worktrees 下，同样不是当前源码。
      '**/.agents/**',
      '**/.pnpm-store/**',
      '**/.workbuddy/**',
      '**/.runtime/**',
    ],
  },
  build: {
    rolldownOptions: {
      onwarn(warning, defaultHandler) {
        // 过滤掉已知的无害警告
        if (warning.code === 'INEFFECTIVE_DYNAMIC_IMPORT') return;
        if (warning.message?.includes('Invalid key')) return;
        defaultHandler(warning);
      }
    }
  }
});
