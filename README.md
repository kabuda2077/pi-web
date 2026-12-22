# Pi Desktop

简体中文 | [English](./docs/README.en.md)

基于 [agegr/pi-web](https://github.com/agegr/pi-web) 构建的 **Windows 原生桌面客户端**（Tauri v2 + WebView2）。开箱即用，无需本机预装 Node.js，与 [pi](https://github.com/earendil-works/pi) CLI 和 `pi-web` 完全共享 `~/.pi/agent/` 数据。

![Pi Desktop 主工作区与左侧对话轮次导航](./docs/desktop/workspace-overview.png)

## 对比原版 `pi-web` 的特点

### 1. 融合式桌面工作区与对话轮次导航

如上图所示，桌面端对高频工作流做了原生化整合：

- **融合单侧边栏（对话 + 项目）**：在原有项目树上方新增独立的**对话（Chats）**分区，支持一键发起不绑定业务仓库的临时对话；每次新建自动分配隔离的子目录，完整复用原版置顶、重命名、归档与右键菜单。
- **无边框原生窗口**：将最小化、最大化/还原、关闭按钮融入 36px 顶栏，支持窗口拖拽、双击最大化与 `F11` 全屏。
- **左侧对话轮次导航（TurnNavigator）**：替代原版右侧滚动缩略条，在对话左侧显示轮次轨道；长对话（超过 8 轮）自动按天折叠分组，悬停即可预览问答摘要与时间戳并点击直达。

### 2. 全局任务中心（Tasks）

![全局任务中心视图](./docs/desktop/tasks-view.png)

点击侧边栏顶部任务入口即可打开跨项目、跨快速对话的**任务视图**，自动按**等待回复 / 运行中 / 最近更新**归类，侧边栏顶部同步显示活跃状态点，点击直达对应会话，按 `Esc` 返回当前工作区。

### 3. 本地文件联动与安全边界

![文件预览栏资源管理器定位与对话文件链接右键菜单](./docs/desktop/file-actions.png)

- **资源管理器直达**：文件预览栏新增**在资源管理器中显示**按钮；对话中的本地文件链接支持桌面右键菜单（打开、在资源管理器中显示、复制路径、复制选中文本）。
- **本地安全约束**：外链仅放行 `http:` / `https:` / `mailto:`；文件定位仅接受本地盘符路径并拒绝 UNC 路径（`\\host\share`），避免 LLM 输出意外触发 Windows SMB/NTLM 认证。

### 4. 宽屏双栏设置与签名应用内更新

![宽屏双栏设置、独立对话目录与应用内更新](./docs/desktop/settings-general.png)

- **宽屏双栏布局**：以纯 CSS 优化「设置 › 常规」的宽屏双栏排布，并支持自定义快速对话存放目录。
- **签名应用内自动更新**：基于 `tauri-plugin-updater` 与 GitHub Releases 签名清单，支持侧边栏新版本提示（可 7 天静默并撤销）及设置底部手动检查、下载进度展示、校验安装与自动重启，并自动复用 `~/.pi/agent/settings.json` 中的 `httpProxy`。

### 5. 模型批量导入与元数据补全

![Provider 详情页模型导入默认上下文窗口配置](./docs/desktop/models-import.png)

在「设置 › 模型」的自定义 Provider 详情中，可预设**导入模型默认上下文窗口**并一键**应用到全部**；批量导入模型时自动查询 `models.dev` 目录补全上下文窗口、定价等元数据。

### 6. Windows 原生运行时保障

- **零依赖安装**：内置 Next.js standalone 产物与固定版本 Node.js 22 LTS（含 `npm` / `npx`，支持正常安装 pi 插件），单文件 Windows NSIS 安装包（约 52 MiB）。
- **无孤儿进程托管**：使用 Win32 Job Object（`KILL_ON_JOB_CLOSE`）托管 Node sidecar、Next.js、PTY 终端与 MCP 子进程树；即使异常崩溃或被任务管理器强杀，内核也会立即清理全部子进程。
- **系统托盘与空闲内存回收**：关闭窗口自动最小化到托盘；退出或重启服务前检测活跃任务与终端并弹出原生确认框；隐藏至托盘且连续空闲 2 分钟无活跃任务时自动释放 WebView2 进程回收内存，再次唤起自动恢复上次页面。
- **原生通知与崩溃自愈**：接管 Web `Notification` 到 Windows 原生 Toast 通知（点击通知自动聚焦主窗口）；支持单实例保护、窗口尺寸位置记忆，以及 WebView2 `ProcessFailed` 渲染进程崩溃自动重载恢复。
- **数据互通且配置零污染**：与 `pi` CLI / `pi-web` 共享 `~/.pi/agent/`（会话、模型、凭证、插件与 Skills）；桌面专属配置、日志与 WebView2 缓存统一存放在 `%APPDATA%\pi-desktop\`（支持 `PI_DESKTOP_DATA_DIR` 覆盖），不向 `~/.pi/agent/` 写入非原版字段。

## 完整继承原版 `pi-web` 能力

Pi Desktop 完整保留原版 `pi-web` 的所有核心功能：会话浏览与树状分支、历史会话 `#` 引用、多格式文件预览与 Git Diff、Git Worktree 切换、集成终端、MCP 与 Code Mode、子代理、Skills / 插件管理以及扩展 Web Cards。

> 如需以命令行、Docker 或局域网远程访问方式运行服务端，请参见上游仓库 [agegr/pi-web](https://github.com/agegr/pi-web)。

## 下载与安装

1. 前往 [GitHub Releases](https://github.com/kabuda2077/pi-web/releases/latest) 下载最新的 Windows 安装包（`Pi-Desktop_*_x64-setup.exe`）。
2. 双击安装（当前用户目录，无需管理员权限），启动后即可使用。
3. 首次使用若未配置模型，可在左下角进入 **模型** 面板完成 Provider 登录或填入 API Key。

**运行说明**

- **系统要求**：Windows 10 / 11 (x64)，需 WebView2 Runtime（Windows 11 默认内置）。
- **端口隔离**：桌面端默认监听 `127.0.0.1:30171`（开发模式为 `30172`），不与独立运行的 `pi-web`（`30141`）冲突。
- **数据目录**：共享数据位于 `~/.pi/agent/`（可通过 `PI_CODING_AGENT_DIR` 指定）；桌面配置与滚动日志位于 `%APPDATA%\pi-desktop\`（可通过托盘菜单直接打开日志目录）。
- **界面语言**：跟随系统或浏览器语言，可在「设置 › 常规 › 语言」切换（桌面扩展已内置简体中文、繁体中文与英文）。

## 源码构建与开发

### 环境要求

- Windows 10 / 11 (x64)
- Node.js >= 22.19.0
- Rust >= 1.88.0（`cargo` / MSVC 工具链）

### 常用命令

```powershell
# 安装依赖
npm ci

# 启动前端开发服务（http://127.0.0.1:30141）
npm run dev

# 类型检查、代码规范、扩展单测、上游边界守卫与 Rust 测试
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\eslint.cmd extensions/ app/api/desktop/ scripts/desktop/
node --experimental-strip-types --test "extensions/tests/*.test.mjs"
node scripts/desktop/upstream-drift.mjs
cargo test --manifest-path src-tauri/Cargo.toml

# 打包 Windows NSIS 安装包并执行运行时冒烟验证
node scripts/desktop/build.mjs
node scripts/desktop/verify.mjs
```

### 低侵入架构与跟进上游

所有桌面端代码与扩展均隔离在独立目录中，通过 [upstream-drift.mjs](./scripts/desktop/upstream-drift.mjs) 严控上游边界（仅在少量上游文件中保留最小接入钩子，禁止直接修改 `lib/`、`hooks/`、`bin/` 等核心目录），以便通过 `git merge` 平滑跟进 `agegr/pi-web` 新版本：

```text
src-tauri/         Tauri v2 / Rust 原生宿主（窗口、托盘、Job Object、通知、自动更新、安全策略）
extensions/        桌面 UI 扩展（侧边栏、任务视图、轮次导航、窗口控制、文件操作、模型导入、样式与 i18n）
app/api/desktop/   桌面专属 Next.js API 路由
scripts/desktop/   独立运行时打包、上游边界检查、上游合并预演与冒烟验证脚本
docs/desktop/      桌面端展示截图
```

更多架构细则与上游同步流程见 [extensions/README.md](./extensions/README.md)。

## 致谢与协议

- 上游 Web UI：[agegr/pi-web](https://github.com/agegr/pi-web)
- 核心 Coding Agent：[earendil-works/pi](https://github.com/earendil-works/pi)
- 交互灵感参考：[abcwyc/pi-agent-desktop](https://github.com/abcwyc/pi-agent-desktop)（对话轮次导航与任务视图设计）
- 许可证：[MIT](./LICENSE)
