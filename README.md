# ChatMark · 对话收藏夹

在 Orca 右侧栏收藏某条回答，给它加标签、写备注。下次记得一个关键词就能搜到原文。关闭会话后仍能阅读、复制和导出保存的快照。

![收藏夹的项目筛选、置顶消息和标签](assets/cover.png)

## 安装

需要 Orca Desktop 1.4.314 或更新版本。在 **Settings → Plugins** 搜索 **ChatMark**，核对发布者为 `fawaikuangtuzhangfei`，或查看[社区收录状态](https://orca.dev/plugins/fawaikuangtuzhangfei/orca-chatmark)。也可以从 GitHub 安装指定版本。

```sh
orca plugin install fawaikuangtuzhangfei/orca-chatmark@v1.1.0 --json
```

本插件需要完整访问权限，才能运行本机 Orca CLI 读取所选会话。请先看下方的数据说明，核对提示中的仓库、版本及权限，再按 Orca 返回的指令确认。界面为简体中文。

**从本地目录版迁移**时先在旧版右上角「···」备份 JSON。文件夹安装的 `local.chatmark` 与 GitHub 安装的 `fawaikuangtuzhangfei.chatmark` 使用不同的存储。安装后在新版导入 JSON，核对收藏条数再停用旧版。

## 开始使用

1. 打开右侧栏的书签图标，点击「从会话收藏」。选择列表中的本机会话，或按标题、项目、Agent 名称、Orca 会话 ID 过滤。
2. 点回答右上方的空心书签直接收藏。点消息正文预览，切换「仅回答」可同时查看提问。进度更新也可能出现在列表里。
3. 保存后点「加标签」，或在收藏夹点铅笔。可以改标题、项目、标签和备注。按 Ctrl+Enter 保存。原始正文始终保留，手动粘贴可另存新版本。
4. 按 `/` 聚焦搜索框。空格分隔的多个词需要同时匹配。用 ↑ ↓ 选择，Enter 打开，Esc 返回。项目和标签可叠加筛选。点详情页图钉置顶。移除后可在 8 秒内点提示条撤销。
5. 在详情点「回看上下文」，侧栏会重新读取该会话，按发言人和完整原文匹配。唯一匹配时滚动到该条消息，重复时标出所有匹配，未匹配时提示原因。不会切换原聊天窗口。
6. 「复制正文」保留原始 Markdown，「复制为上下文」会加上来源、备注和引用标记。代码块也能单独复制。粘贴和发送由你决定。

![在会话中选择消息，打开收藏查看代码与上下文](assets/views.png)

## 读不到早期回答怎么办

本版 Orca 的公开插件 API 未提供原生消息按钮。ChatMark 仅通过本地 CLI 的 agent list 和 agent read 读取信息，不需要打开历史全文索引。Orca 每次最多返回最近 100 条记录，工具调用也占数量。已关闭的会话可能不再可读。返回结果没有稳定的单条消息标识，聊天清空后即使会话 ID 没变也可能无法匹配。

在会话页面点「粘贴更早的消息」可保留会话关联。想单独保存资料，点首页「粘贴收藏」，或在收藏夹的非输入区域直接粘贴，确认后保存。手动粘贴按助手回答记录。如果 Orca 标明内容被截短，或单条超过 50 万个 UTF-16 单位，收藏和导出时都会标成片段。同一会话中，同角色、同完整度的相同原文只存一条。

## 数据与权限

- 使用 `trusted-worker`，以当前系统账号运行。系统层面可读文件、联网和启动程序。当前实现只调用本机安装位置的 Orca CLI，参数限定为本机列表和指定 UUID 会话的只读命令。插件不会联网、自动发消息、向终端写入或在后台扫描。仅处理你主动粘贴的内容。
- 点击会话列表才执行 agent list。CLI 可能附带各会话的末条回复，插件丢弃这些预览。只在选中会话、刷新或回看时执行 agent read。面板内存会保留当前视图，返回收藏夹即可退出。未收藏的聊天正文不写入插件存储。
- 只声明 storage:own。收藏以明文保存在本机 Orca 的插件专属存储，包含正文、角色、标题、时间、项目与来源、标签和备注。容量为紧凑 JSON 合计 1 MiB，最多 4000 条。请避免保存密钥、客户隐私或其他不应保留的内容。
- 「更多」可把筛选结果导出为 Markdown，或将全部收藏导出为 JSON 备份。导入只接受 ChatMark JSON，确认后合并，保留已存在的条目。备份为明文。请在移除插件或更换安装来源之前备份。Markdown 会保留原文中的链接和标记，交给其他应用前请检查。

## English

Save a single answer from a local Orca conversation, search across projects, tag and annotate it, and copy it into a new conversation. The sidebar's bookmark button stores a snapshot. Context lookup matches the speaker and exact text within the latest 100 records, including tool calls. Use manual paste for older messages. Export filtered results as Markdown or back up the full collection as JSON.

Orca Desktop 1.4.314+ is required. The UI is in Simplified Chinese. This plugin runs a full-access worker to call the local Orca CLI on demand. No automatic sends or external services. Saved messages, metadata and backups are plaintext. The local collection is limited to 1 MiB. Back up before switching installation sources.

## 开发与验证

解压后选择包含 orca-plugin.json 的目录安装。通过 Settings → Plugins 访问本地插件，或在命令行运行 `orca plugin install "<插件目录的绝对路径>" --json`，核对来源、文件和权限后按 Orca 提示确认。

无构建步骤。panel 是 HTML 侧栏，src/worker.mjs 管理本机读取、分块传输和多窗口保存，src/cli.mjs 封装 Orca CLI。测试使用合成数据。

```powershell
orca plugin types . --json
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
python -X utf8 tests/panel_ui.py
.\scripts\package.ps1
```

界面测试需要 Python Playwright 和 Chromium。打包脚本只收录运行文件及说明，输出到 .orca/dist。剪贴板和存储模块改编自 PromptKit，许可见 THIRD-PARTY-NOTICES.txt。
