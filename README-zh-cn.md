# LangUp

[English](README.md) | 简体中文

> 跨平台**图形界面**工具：一键自动**下载 → 校验 → 安装 → 配置 PATH**，搞定常见编程语言的编译器与工具链。
> 支持 **Windows / macOS / Linux**。基于 Electron + Node.js，MIT 开源。

![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue)
![license](https://img.shields.io/badge/license-MIT-green)

## 它能做什么

打开窗口是一列干净的工具链清单（极简风格；**深色 / 浅色主题**默认跟随系统，右上角可手动切换），点「安装」即可。LangUp 会自动：

1. 根据当前**操作系统与 CPU 架构**挑选官方安装包；
2. 流式**下载**并实时显示进度，能拿到官方校验值时做 **SHA256 校验**；
3. **解压 / 静默安装**到统一目录 `~/.langup/toolchains/`；
4. 自动**配置 PATH**（Windows 写用户级环境变量并广播；Unix 写入 shell 配置托管块）；
5. 记录安装状态，支持**卸载**、**环境体检**、导出 **PATH 脚本**。

## 支持的工具链

| 名称 | 说明 | Windows | macOS | Linux |
|------|------|---------|-------|-------|
| `gcc` | C/C++ (GNU) | WinLibs MinGW-w64 | Homebrew | 系统包管理器 |
| `clang` | C/C++ (LLVM) | LLVM 官方安装包 | Homebrew / Xcode CLT | 系统包管理器 |
| `rust` | Rust | rustup | rustup | rustup |
| `go` | Go | 官方包 | 官方包 | 官方包 |
| `node` | Node.js (含 npm) | 官方包 | 官方包 | 官方包 |
| `zig` | Zig | 官方包 | 官方包 | 官方包 |
| `java` | Temurin JDK 21 | 官方包 | 官方包 | 官方包 |
| `python` | Python | 官方安装包 | Homebrew | 系统包管理器 |

> `go / node / zig / java / rust` 在三大平台都走官方包，**无需管理员权限**。
> `gcc / clang / python` 在 Linux/macOS 上走系统包管理器，可能需要相应权限。

## 快速开始

需要 **Node.js 18+**（建议 20/22）。

```bash
# 1. 安装依赖
npm install

# 2. 启动图形界面
npm start
```

> **中国大陆网络提示**：Electron 二进制从 GitHub 下载可能很慢，可改用镜像：
> ```bash
> # Windows (PowerShell)
> $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install
> # macOS / Linux
> ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install
> ```
> 若环境里设置了 `ELECTRON_RUN_AS_NODE=1`，请先取消，否则 Electron 会退化为纯 Node 而无法打开窗口。

## 打包发布

```bash
npm run dist:win     # Windows: NSIS 安装包 + 便携版
npm run dist:mac     # macOS: dmg + zip
npm run dist:linux   # Linux: AppImage + deb
```

产物输出到 `release/`。跨平台打包通常需在对应系统上执行（或用 CI）。

## 命令行 / 测试

核心安装引擎与界面解耦，可独立测试：

```bash
npm test                            # 单元测试（离线，覆盖版本解析/PATH/解压/状态等）
node scripts/smoke.js node          # 无界面冒烟：真实 安装→版本验证→卸载 往返
node scripts/preview-shot.js out.png dark   # 离屏界面截图（dark | light）
```

## 工作原理与目录

- 安装根目录：`~/.langup/`（可用环境变量 `LANGUP_ROOT` 覆盖）
  - `toolchains/<name>-<version>/` 各工具链文件
  - `state.json` 安装状态
  - `env.sh` / `env.fish` / `env.ps1` / `env.cmd` 生成的 PATH 脚本
- PATH 配置：
  - **Windows**：写入用户级 `Path` 并广播 `WM_SETTINGCHANGE`，新开的终端即生效。
  - **Unix**：在 `~/.profile`、`~/.bashrc`、`~/.zshrc`、fish 配置中写入幂等托管块，source `env.sh`。
- 卸载只移除本工具安装的目录与 PATH 条目，不影响系统其它配置。

## 项目结构

```
src/
  core/            纯 Node.js 安装引擎（可单测、可无界面运行）
    platform.js    平台/架构检测
    net.js         下载（重试/进度/SHA256/活动超时）
    extract.js     zip / tar 解压
    registry.js    工具链注册表 + 版本解析
    state.js       状态持久化
    pathenv.js     PATH / 环境变量配置
    pkgmanager.js  系统包管理器
    installer.js   安装/卸载编排
  main.js          Electron 主进程 + IPC
  preload.js       安全桥接
  renderer/        界面（index.html / styles.css / app.js）
test/              单元测试
scripts/smoke.js   冒烟测试
scripts/preview-shot.js  离屏界面截图
```

## 安全说明

- 所有下载均来自**官方源**（go.dev、nodejs.org、ziglang.org、Adoptium、rust-lang.org、GitHub 官方 release、python.org）。
- 能获取官方校验值时进行 SHA256 校验；下载原子落盘，失败自动重试。
- 界面启用 `contextIsolation`，渲染层不直接接触 Node API。

## 许可证

[MIT](./LICENSE)