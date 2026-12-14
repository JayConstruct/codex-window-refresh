# 项目账号调度、插件会话粘性与官方重置卡

V2 预发布版本 v0.2.0-rc.21 增加业务选号和赠送重置卡管理。它们分别有开关，升级默认关闭；旧查询、唤醒规则保留。需要同时更新原生桥和独立后台并重启 CPA，数据库迁移到 schema 10。升级前备份一致数据库；不能把 schema 10 直接交给 rc.20 或更早后台。

rc.23 增加下述插件会话粘性接管。数据库保持 schema 10，旧调度配置自动补充子代理继承开启、仅额度或认证失败时重绑的默认值。已有调度总开关保持不变；加载新粘性管理必须同时更新后台、原生桥并重启 CPA。

## 项目与账号

rc.26 起支持客户端自动目录标识，无需维护 `projects.json`。rc.27 客户端默认使用已记住的 ID 或 `cliproxyapi`，提供商启动报错时可输入实际 ID 并保存；已有 rc.26 服务端可以继续使用。Linux/macOS 在运行 Codex 的电脑安装或更新客户端（Python 3.10+、curl，无需 sudo）：

```sh
curl -fSL -H 'Cache-Control: no-cache' https://raw.githubusercontent.com/JayConstruct/codex-window-refresh/main/scripts/install-client.sh -o /tmp/cwr-client-install.sh && bash /tmp/cwr-client-install.sh
```

默认安装到 `~/.local/bin`。检测到 `~/.codeman/app` 时，自动为 Codeman 的 Codex 模式配置客户端启动入口及 `CPA_API_KEY` 环境转发。**安装或更新后重启 Codeman 服务**，rc.39 起在新建或恢复的交互窗口内选择官方或 CPA；符合项目头添加条件时按工作目录携带项目标识，模型、推理强度、动画及恢复会话参数继续由 Codeman 传入。

Codeman 使用默认用户服务 `codeman-web.service` 时，一条命令安装本版客户端、配置入口并重启 Codeman：

```sh
curl -fSL --retry 3 https://raw.githubusercontent.com/JayConstruct/codex-window-refresh/v0.2.0-rc.46/scripts/install-client.sh -o /tmp/cwr-client-install.sh && bash /tmp/cwr-client-install.sh --codeman-dir "$HOME/.codeman" && systemctl --user restart codeman-web.service
```

使用其他启动方式时，仅运行安装器，再通过原来的管理方式重启 Codeman。

Codeman 入口使用其 CLI 注册表 `~/.codeman/clis.json`，通过已安装的 `app/dist/config/cli-registry` 模块读取并校验当前启动模板；保留其他 CLI、Codex 开关及现有参数。原有环境转发列表保留，并为 tmux 及 Docker 子进程添加 `CPA_API_KEY` 名称；值仍由 Codeman 服务环境提供，不写入注册表或启动参数。首次修改已有注册表时保存 `clis.json.cwr-backup`，注册表及备份使用 `0600` 权限。重复安装更新入口路径，不重复添加启动参数或环境变量名称。不替换原始 Codex 程序，不修改 shell 或 Codex 配置。无效注册表、已有自定义 Codex 启动命令或缺少注册表模块时，原注册表保持不变并提示原因。

仍提供 `cwr-codex` 命令及兼容原路径的 `cwr-codex.py`，终端可直接使用；未加入 PATH 时可运行 `~/.local/bin/cwr-codex`。自定义安装目录使用 `--bin-dir /absolute/path`；Codeman 入口记录客户端绝对路径，不要求安装目录已在 Codeman 的 PATH 中。`--codeman-dir /path/to/.codeman` 可指定包含 `app` 的 Codeman 数据目录，`--no-codeman` 仅安装客户端。已有客户端也可执行 `cwr-codex --setup-codeman /path/to/.codeman` 单独配置。配置 Codeman 入口另需 Node.js 及支持 CLI 注册表的 Codeman；普通客户端仍只需 Python。重新下载并运行同一安装命令即可更新，下载或校验失败不会覆盖旧脚本。已有 Codex 配置和目录映射保留。离线安装可在完整解压的发行包中运行 `bash install-client.sh`，无需 curl。

1. 已发布 rc.27–rc.37 客户端使用已记住的提供商 ID 或默认 `cliproxyapi`，缺失时报错并交互修复。rc.38 客户端须先按[自动检测说明](#官方登录与-cpa-切换)登记 CPA 完整地址并选择 `auto`。在 Codeman 中选择项目目录，以 Codex 模式启动会话，再发送一次正常请求；终端也可进入项目目录执行 `cwr-codex`。
2. 在面板“账号调度与重置卡”找到“客户端最近出现的项目”。客户端上报目录名和 `dir-` 开头的稳定标识；点击“匹配账号”，可填写便于辨认的项目名称，再从 CPA 账号清单选择首选账号。
3. 开启业务账号调度并“保存并应用全部设置”。账号偏好保存在服务端，后续新会话按该项目选择账号，客户端无需重新下载文件。已有会话绑定继续沿用原账号。

标识使用 SHA-256，输入为固定版本前缀、客户端操作系统和解析符号链接后的绝对项目路径。优先使用最近的 Git 项目根目录（包括 worktree），否则使用启动目录；同一 Git 项目的子目录使用同一标识。路径移动后标识会改变；相同操作系统下的相同绝对路径会得到相同标识，即使来自不同电脑。需要将这些目录分别配置时，可用原有 `--project` 手动指定不同项目。

客户端通过 `X-CWR-Project` 传入标识，并用 `X-CWR-Project-Name` 附带百分号编码的目录名（最多 64 个 UTF-8 字节），不发送完整路径。原生桥只从已认证、候选全部属于 Codex 的正常业务选号中记录自动目录标识，不读取正文。观察使用有界内存事件队列，不在选号路径访问数据库或网络；同一缓存项目的重复观察合并一分钟。后台持久保存最近最多 1024 个标识、目录名及首次/最近出现时间，面板支持搜索及每页十条。观察不会创建项目偏好、修改设置 revision、产生模型调用或制造活动会话；关闭业务调度时仍可记录项目，但不介入选号。

**自动发现需要一并更新到 rc.26 客户端、独立后台和原生接入层，并重启 CPA。** 数据库从 schema 10 升至 11，只增加项目观察记录，保留账号、规则和兑换防重记录；schema 11 不能直接交给 rc.25 或更早的后台。rc.25 安装包使用旧方式，不包含自动发现。

兼容已有 `projects.json` 时，可继续在“项目目录与账号匹配”中维护目录和账号：

1. 新增项目并填写项目标识、运行 Codex 的电脑上的绝对目录；同一项目可填写多个目录。也可导入客户端已有的 `projects.json`，同名项目的首选账号会保留，目录冲突时整个导入不应用。
2. 点击项目的“匹配账号”，在 CPA 已同步的 Codex 账号清单中点选首选账号。支持账号 ID 或完整本地别称搜索、状态筛选和独立分页；显示已有的五小时、周额度及观测时间，查看和刷新清单不查询上游、不发送模型。
3. 保存全部设置，再点击“下载目录映射”。将文件放到客户端的 `~/.config/cwr/projects.json`，通过下述启动器运行 Codex，目录才会转换为调度请求中的项目标识。

目录清单来自手动登记或导入客户端文件，后台不读取客户端文件系统。每个项目最多 16 个目录、1000 个首选账号，总计最多 128 个项目，完整设置不超过 256 KB。同一目录不能重复分配，嵌套目录允许；启动器在客户端解析符号链接并使用最长路径匹配。混合平台清单中的其他操作系统绝对路径会被启动器跳过。

目录作为可选的管理元数据与项目偏好一起按 revision 保存，旧配置无需修改；项目名称同样是管理元数据。发布给接入层的项目偏好只包含项目标识与首选账号，不包含客户端目录或显示名称。rc.25 起，完整支持大于 6 KB 的调度设置需要同时更新到 rc.25 原生接入层，并显式重启 CPA。

高级文本编辑仍支持项目首选账号，每行例如：

```text
project-a = account-1, account-2
project-b = account-3
```

文本编辑时，同名项目保留已登记目录；删除或重命名项目会移除对应的目录映射。目录与项目账号只在保存后应用，未保存、配置冲突或保存结果待核实时不能下载新映射。

这些是首次分配时的软偏好：首选账号不可用或达到并发上限时，可以回退其他可用候选。项目标识不授予账号访问权限。CPA 原有模型支持、禁用、冷却和显式指定账号继续生效；新会话优先最高可用优先级，已有绑定可以继续使用较低优先级账号。插件声明 `scheduler_across_priorities` 以接收这些候选。已有其他选号插件时，应避免同时启用多个选号插件，宿主只选择一个活动 Scheduler。

客户端使用仓库或安装包内的 Python 启动器：

```sh
python3 scripts/cwr-codex.py --project project-a --directory /work/project-a
```

rc.38 客户端通过脚本或已配置的 Codeman Codex 入口启动时，只有生效配置匹配已登记 CPA 完整地址，才为本次 Codex 进程传入 `X-CWR-Project` 请求头设置；终端直接运行原始 `codex` 时，不额外添加项目头。普通客户端使用 Python 3.10+ 即可，无需安装 `tomli`；配置检测由 Codex 原生 `config/read` 完成。

已发布 rc.27–rc.37 的客户端使用已记住的 ID 或默认 `cliproxyapi`，提供商缺失时报错并交互修复。rc.38 改为自动读取生效提供商，不再猜测 ID 或等待输入；旧 `client.json` 的提供商字段仍保留，仅在显式 CPA 模式下作为匹配约束。安装或更新保留设置及模式选择。

`--provider my_proxy` 约束本次 CPA 提供商，不改变保存值。rc.39 在 CPA 模式下允许选择配置中已定义且地址已登记的该提供商，即使 Codex 全局默认仍为官方；`auto` 仍只检查当前生效提供商。成功匹配后，启动器将项目头、提供商和完整地址一并写入本次启动参数，防止配置文件随后变化导致项目头被重定向；不改写 Codex 配置文件或服务器调度总开关。模型、推理强度和恢复参数继续透传。

这些是[当前客户端启动器](../../scripts/cwr-codex.py)的用法，旧安装器需要更新后才会配置 Codeman 入口。rc.25 安装包仍包含提供商检测逻辑。当前脚本的显式 `--project` 和原有目录映射可配合旧后台使用，自动发现需要后台和接入层至少为 rc.26。rc.27 的提供商交互修复可单独更新客户端。启动器不保存密钥、不改写请求正文，请求头仅通过本次启动参数传入。

需要沿用自定义项目标识或将多个目录合并到同一项目时，可选创建 `~/.config/cwr/projects.json`：

```json
{"projects":[
  {"directory":"/work/project-a","project":"project-a"},
  {"directory":"/work/project-b","project":"project-b"}
]}
```

然后在 Codeman 中使用对应目录启动 Codex，或在终端执行 `python3 /path/to/cwr-codex.py`。在确认 CPA 目标后，手动 `--project` 优先，其次是现有目录映射的最长路径匹配，最后自动生成目录标识；默认映射文件不存在时直接使用自动标识，不创建文件。`--map` 可指定另一份映射，显式指定的文件不存在、内容损坏或映射重复时会报错。希望已有目录改用自动标识时，移除对应映射即可。使用 `cwr-codex` 时，Codex 参数放在 `--` 后，例如 `cwr-codex -- exec "检查测试结果"`。启动目录可用原生 `-C`/`--cd` 指定，也可使用启动器的 `--directory`；项目标识按最终目录计算。终端直接执行 `codex` 可普通启动。

## 官方登录与 CPA 切换

rc.39 客户端在每次交互启动时提供连接选择，rc.38 的自动检测和显式模式继续保留。旧客户端需先运行上面的安装命令更新。安装保留客户端设置；已经保存的默认模式不变。

### 每个窗口单独选择连接

在终端运行 `cwr-codex`，或从 Codeman 新建、恢复 Codex 会话后，在该窗口的终端中选择：

```text
Codex 连接选择
工作目录：/work/project-a
  1. 官方（ChatGPT 登录）
  2. CPA
选择连接 [1/2，q 取消]：
```

输入 `1` 或 `official` 使用官方 ChatGPT 登录；输入 `2` 或 `cpa` 使用已登记 CPA；输入 `q`、Ctrl+C 或关闭输入可取消启动。已保存 `official`／`cpa` 默认模式时，菜单允许回车采用该默认项；默认 `auto` 时须明确选择。模型、推理强度、动画及恢复会话参数继续传给 Codex。

**多个窗口可以同时使用不同连接。** 例如 A 窗口在 `/work/project-a` 选择官方，B 窗口在 `/work/project-b` 选择 CPA；后续窗口仍各自选择。菜单选择只用于当前子进程，不写入 `client.json` 或 Codex 配置，也不改变其他窗口；CPA 项目标识按各自最终工作目录计算。仅重连正在运行的 Codeman 终端不会重启进程，也不会再次出现菜单。

终端也可直接指定连接，跳过本窗口的菜单：

```sh
cwr-codex --directory /work/project-a --mode official
cwr-codex --directory /work/project-b --mode cpa
```

官方需要有效 ChatGPT 登录。CPA 需要在 Codex 用户配置中已有提供商定义，并登记其完整 API 地址。CPA 模式优先使用匹配的当前提供商；当前默认为官方等其他目标时，使用唯一匹配的已登记 CPA 定义，或由 `--provider`／已保存提供商 ID 指定。多个候选不能唯一确定时会报错，不猜测；原生 `-c model_provider=...` 与所选 CPA 冲突时也会报错。选择不会创建提供商定义或复制登录凭据。

同时使用官方与 CPA 时，CPA 应通过提供商自己的 `env_key` 使用独立 API Key，官方继续使用 Codex 的 ChatGPT 登录。例如在 Codex 用户配置中定义 CPA（地址替换为实际值）：

```toml
[model_providers.cliproxyapi]
name = "CPA"
base_url = "http://127.0.0.1:8317/v1"
wire_api = "responses"
env_key = "CPA_API_KEY"
requires_openai_auth = false
```

为启动客户端的环境设置 `CPA_API_KEY`，并登记上述完整地址。使用 Codeman 时，该变量也须由 Codeman 服务传给子进程；只在另一个终端设置变量不会更新已运行服务的环境。不要轮流用 `codex login --with-api-key` 和 ChatGPT 登录保存两种凭据：它们共享 Codex 登录缓存，强制登录方式与缓存不符时 Codex 会退出登录；菜单本身不隔离或备份该缓存。使用提供商独立 Key 后，CPA 不依赖这份官方登录缓存，两个渠道可以并行。参见[官方认证说明](https://learn.chatgpt.com/docs/auth)及[提供商配置](https://learn.chatgpt.com/docs/config-file/config-reference)。

菜单仅在标准输入及标准错误均为终端、启动交互会话且未显式传入 `--mode` 时显示。管道输入、`exec`、`review`、`login`、`app-server`、帮助及版本等命令继续使用保存的默认模式，不读取或消费输入来选择连接。自动化或需要保持原生路由时可显式使用 `--mode auto`。

### 地址登记与默认模式

登记允许接收项目头的完整 CPA API 地址，并按需设置非交互默认模式（下面是示例，应替换为实际配置值）：

```sh
cwr-codex --trust-cpa-url http://127.0.0.1:8317/v1
cwr-codex --set-mode auto
cwr-codex --status
```

`auto` 不改变登录方式或请求路由。未登记任何地址时直接运行 Codex，不进行额外检测或添加项目头；已登记地址时，通过本地 `codex app-server` 的 `config/read` 读取配置层及本次 `-c` 覆盖，最多等待四秒，不创建对话或发送模型请求。只有自定义提供商的完整地址匹配登记值才加头，内置提供商均不加头。协议、主机、端口、路径均参与匹配；标准端口、主机大小写和末尾斜杠会规范化。地址不能带凭据、查询参数、片段或 URL 编码；官方 `openai.com`、`chatgpt.com`、`chat.com` 及其子域不可登记。登记表示用户确认它是 CPA，不会根据提供商名称、未知域名或服务端响应猜测。

提供商可以显式设置标准 CPA 模型目录：`model_catalog_url` 必须与规范化后的 `base_url + "/models"` 完全匹配，例如 `base_url = "http://127.0.0.1:8317/v1"` 对应 `model_catalog_url = "http://127.0.0.1:8317/v1/models"`。匹配后将模型目录地址一并固定在本次启动参数中。其他主机、协议、端口或路径，以及带凭据、查询参数、片段的模型目录均不通过检查。CPA 模式会显示模型目录的具体拒绝原因；没有地址匹配项与多个候选分别报错。

当前 Codex app-server 不接受 CLI 的 `--profile`，因此遇到显式或默认 profile、本地模型、远程服务、提供商受组织策略控制、模型目录未通过上述检查、配置读取失败或地址不匹配时，`auto` 保留原生启动参数且不新增项目头。显式 `cpa` 模式在上述情况明确报错并停止，避免误以为调度已开启。使用 profile 的用户若需要项目调度，应先使用不带 profile 的已登记 CPA 配置；不会通过手动解析 TOML 猜测 profile 的生效结果。

这项保护限制的是本客户端新增的项目头，不会移除用户自己在配置或参数中写入的请求头，也不控制已登记 CPA 的重定向及上游转发规则。切换为官方配置后，自动模式直接使用原生 Codex；如果希望即使原配置仍指向 CPA 也强制使用官方登录，可选择下面的 `official` 模式。

```sh
cwr-codex --set-mode official   # 保存默认模式；交互菜单可回车选择官方
cwr-codex --status              # 查看客户端模式、提供商约束及已登记地址
cwr-codex -- login              # 如需登录，使用官方浏览器登录
```

远程或无浏览器环境可运行 `cwr-codex --mode official -- login --device-auth`。已有有效 ChatGPT 登录时可以直接从 Codeman 新建或重新启动 Codex 会话，并在菜单选择官方。Codeman 继续使用同一个 CWR 启动入口，模型、推理强度、动画设置和恢复参数保留。默认模式在每次启动时读取，交互窗口还可单独选择；已接入 CWR 的 Codeman 无需为选择不同连接重启服务，正在运行的 Codex 进程不会被改变。

官方模式跳过目录映射及项目标识生成，不注入 `X-CWR-Project` 或创建 `model_providers.openai` 表；仅为子进程传入以下覆盖，原有 `config.toml`、profile 文件和 CPA 定义保留：

```toml
model_provider = "openai"
forced_login_method = "chatgpt"
openai_base_url = "https://chatgpt.com/backend-api/codex"
chatgpt_base_url = "https://chatgpt.com/backend-api/"
```

这些值对应原生 Codex 的 ChatGPT 订阅登录及推理路径，参见[官方登录说明](https://learn.chatgpt.com/docs/auth)、[配置参考](https://learn.chatgpt.com/docs/config-file/config-reference)及[官方推理转发路径](https://learn.chatgpt.com/docs/enterprise/connect-to-a-gateway#handle-credentials-at-the-gateway)。仅在官方子进程中移除 `OPENAI_BASE_URL`、`CHATGPT_BASE_URL`、`OPENAI_API_KEY`、`CODEX_API_KEY` 环境覆盖，代理、证书及其他环境变量保留。客户端不读取或复制登录凭据；登录仍由 Codex 管理。首次从 API Key 身份切到强制 ChatGPT 登录时，Codex 可能要求重新登录。切回 CPA 不会恢复或替换先前的登录凭据，CPA 如需重新认证仍按原来的方式处理。

设置 CPA 默认模式：

```sh
cwr-codex --set-mode cpa
```

采用 CPA 模式时，要求 Codex 中存在匹配已登记地址的提供商，并在保存过提供商 ID 时使用该约束；未登记地址会提示先使用 `--trust-cpa-url`。未保存过模式的旧设置按 `auto` 解释，不会继续无条件注入项目头。只临时改变一次可用 `cwr-codex --mode auto -- ...`、`--mode official -- ...` 或 `--mode cpa -- ...`，不会修改保存值；官方模式不接受 `--provider`。模式不检测登录凭据，也不在出错后切换路由。

`--trust-cpa-url`、`--set-mode`、`--status` 与 `--setup-codeman` 均为独立管理命令，不能同时传入启动模式、提供商或原生 Codex 参数。官方模式拒绝原生参数中对提供商、登录方式、地址的冲突覆盖，以及 `--oss`、`--local-provider`、`--remote`；普通模型和 profile 参数继续透传。`exec --` 后的字面提示词保持不变。管理策略仍由 Codex 执行，客户端不会绕过组织要求。

模式、提供商约束和已登记 `cpa_urls` 同存于 `$XDG_CONFIG_HOME/cwr/client.json`（默认 `~/.config/cwr/client.json`），更新时合并保留已有字段，以临时文件替换并使用 `0600` 权限。最多登记 32 个地址，总设置不超过 4096 字节。可编辑 `cpa_urls` 移除不再使用的地址。Codeman 与切换命令需以同一用户和相同 `XDG_CONFIG_HOME` 运行。设置文件损坏、模式、提供商 ID 或登记地址无效时明确报错并停止，不会静默恢复 CPA，也不会覆盖损坏文件；修复该文件后再切换模式。

## 额度分配

先保留当前会话绑定，再考虑父会话继承；确实需要新账号时，按宿主最高可用优先级 → 项目首选组 → 新鲜有效额度 → Pro 偏好（可选）→ 临近重置/重置卡到期 → 当前并发占用选择，完全相同时轮换。项目偏好或重置时间变化不会拆掉已有绑定。显式指定账号只影响本次请求，不建立或改写会话绑定。

在“账号调度 → 会话与分配策略 → 更多调度参数”中开启“同优先级、同项目偏好下优先使用额度有效的 Pro 账号”（`prefer_pro`，默认关闭）。开启后，新分配和备用选号在同一 CPA 优先级、同一项目偏好下优先选额度有效的 Pro。已有会话不会因开启偏好而换号。更新独立后台与原生桥并重启 CPA 后，查询一次账号额度，确认账号详情已识别为 Pro。

通常需要新鲜的五小时额度、周额度和使用许可才能获得额度排序优先。已识别的 Pro 若只返回周额度，周余额和许可有效即可参与同样的排序，即使未开启 Pro 偏好也适用。若同时返回两个窗口，仍需两者都有效。新鲜耗尽证据排除账号，额度未知或过期仍以 CPA 提供的可用候选为准。账号身份与额度新鲜度分开保存，过期额度不会拆掉有效绑定。原生桥只读取内存，每次选号不访问数据库、不主动查询上游。后台每两秒更新快照；十秒未续期时停止使用旧额度排序，继续由插件基于内存绑定、宿主可用候选和本地并发选号，已知兑换保护继续保留。额度证据默认最长有效五分钟，仍需开启合适的自动额度查询以持续获得优先调度。

并发保护包含按宿主 `selection_id` 建立的短暂预约、账号选定后的活动请求以及完成释放。同一次选号重试不会重复预约。预约十五秒过期，缺失完成的活动记录最长保留十分钟；总共最多 4096 项在途记录，达到上限拒绝新选号，不覆盖活动记录。它是基于生命周期观测的本地保护，不提供跨进程、跨插件的原子执行租约。绑定账号繁忙或正在兑换时返回 `scheduler_busy`，不为了并发临时换掉该绑定。

### 五小时余额提前换号

在“账号调度 → 会话与分配策略”开启业务账号调度后，可以分别设置两个剩余百分比。默认在当前账号五小时额度剩余 **10%** 时准备备用账号，在剩余 **5%** 时尝试切换，两条边界都包含等号。调度设置 API 中对应的字段为 `standby_query_percent` 和 `early_switch_percent`。已有设置缺少这两个字段时也使用上述默认值。提前换号填 **0** 可同时关闭备用查询和提前换号。

准备期间继续使用当前账号。若本次请求的可用候选中已有新鲜观测确认余额高于换号阈值，直接复用该观测。否则后台按候选顺序逐个执行只读额度查询，遵守自动查询排除时段，并与同一凭据正在等待或执行的查询合并。查询记录显示“备用账号额度查询”。

仅有周额度的 Pro 可以作为备用账号，要求周余额高于提前换号阈值。它作为当前账号时，周余额不会触发五小时备用查询或提前换号。

到达换号阈值后，下一次选号优先使用已确认充足的可用备用账号，并将会话绑定到它。正在执行的请求继续完成，显式指定账号沿用指定值。若备用账号的余额也低、尚未核实或已达并发上限，仍按当前账号的额度与并发限制接单。实际切换可在分流记录中查看“五小时余额提前换号”。启用此功能需要配套更新独立后台和原生桥，并重启 CPA。

## 插件会话粘性

在“账号调度与重置卡”开启业务账号调度后，插件统一管理主会话、子代理、分支和压缩后会话的账号绑定；这些 Codex 请求由插件选号，不依赖 CPA 内置粘性缓存。关闭调度则不再由插件选号。仅处理候选均属于 Codex 的请求，混合提供商及其他提供商继续交给 CPA；插件自己的后台模型操作保持精确账号执行。

接管实现以 CPA v8.0.47 的插件契约为基线，使用跨优先级候选、规范会话/父会话元数据、每次选号 ID 和执行结果通知；旧宿主需先确认这些接口是否齐备。CPA 原有粘性设置无需改写，插件开启时使用本页的绑定策略。

绑定按已认证 `caller_scope`、项目、提供商、请求模型和规范会话 ID 隔离。优先使用 CPA 的 `canonical_session_id`、`parent_session_id`，兼容常用会话和父线程请求头，头名称不区分大小写。不读取提示词或正文来猜父子关系；客户端或宿主未提供父标识时，无法自动继承。缺失调用者、模型或会话标识时正常选号，但不建立共享绑定。

绑定在选号时就建立，不等待首个请求完成。首个请求处于选号预约或执行中时，后续同会话请求仍优先沿用该账号；开启父会话继承后，新子会话也可继承这个尚在执行中的绑定。预约和执行中的请求都计入账号并发保护，达到上限时返回繁忙，不为了并发换号。

“子代理继承父会话账号”默认开启。新子会话、分支及压缩后新会话首先尝试父会话相同模型的绑定；父会话跨模型的现存绑定一致时，也可继承到宿主确认支持的另一模型。继承后创建子会话自己的记录，后续子会话重选不改写父记录；嵌套子代理同样处理。关闭开关只阻止新的继承，已建立的子会话绑定继续生效。

“失败后的重绑定条件”有两种：

- 默认 `quota`：执行以 401、403、429 失败时解除对应绑定，短暂避开失败账号再选；临时网络、408、5xx 故障保留原绑定。原账号不在本次宿主候选中时允许本次回退，之后可回到原账号。
- `any`：除额度和认证失败外，临时网络、408、5xx 失败也解除绑定，原账号不在本次候选中时重新绑定可用账号。客户端取消、拦截拒绝和 400/404/422 请求错误均不触发该策略。

账号被删除、禁用、凭据绑定替换或取得新鲜耗尽证据时，旧绑定失效。通过 CPA 的 `usage.handle` 读取单次上游执行的选号 ID、账号与失败状态码，即使宿主内部换号后最终成功，也能处理先前失败；逻辑请求完成事件补充取消与最终失败状态。保留有限期的选号归属，旧账号上的迟到失败不能清除后来建立的新绑定。通知不读取或保存客户端 API key、失败正文、提示词和 token 用量。显式账号指定始终遵从 CPA 的候选过滤，并保留原会话绑定。

“会话空闲失效时间”默认 1800 秒，实际使用会续期；最多保存 4096 个绑定，满时淘汰最早失效的记录。绑定只在原生桥内存中，CPA 重启、插件卸载或切换调度开关会清空，独立后台重启不清空。旧 CPA 内置缓存不迁入，接管后的首次请求重新建立插件绑定。

## 官方赠送重置卡

正常账号额度查询会保留上游 `/wham/usage` 中可选的 `rate_limit_reset_credits.available_count`，页面可直接显示卡片数量，不增加请求，也不要求安装 Codex CLI。缺失字段表示未知，不能推断为零。数量摘要不含卡片 ID 和到期时间；它们由独立详情查询补充。新数量与旧详情数量不一致时，不展示旧卡片列表；摘要更新不会刷新详情的观测时间。

卡片详情查询和兑换默认使用 CPA 的通用 `host.http.do` 通道，无需安装 Codex CLI。只允许访问上游两个固定接口：`GET /backend-api/wham/rate-limit-reset-credits` 读取详情，`POST /backend-api/wham/rate-limit-reset-credits/consume` 兑换指定卡片。使用绑定账号的 OAuth 凭据及上游账号 ID，凭据与原始响应不落盘，不调用模型；请求前后复核账号绑定。账号显式代理/direct 优先，其次为 `--reset-proxy`，均未配置时通过 CPA HTTP 继承宿主全局代理。每次请求持有独立操作句柄，取消会传递至宿主，不跨宿主实例重放。

仅显式设置 `--codex-binary /absolute/path/to/codex` 时使用 CLI 兼容通道；安装器会保存该参数。CLI 需要支持 `account/rateLimits/read`、`rateLimitResetCredit/consume` 及外部 ChatGPT token 登录，使用临时 CODEX_HOME、内存凭据和 stdio RPC。此通道沿用 Codex 进程网络栈及代理环境，不能继承 CPA 全局代理。HTTP 兑换遇到超时或回执不明时不会自动切换 CLI 重发。“刷新记录”只读取本地记录与通道配置，不查询或兑换上游卡片。

卡片数量优先复用已有额度查询，以及真实用户 WebSocket 额度事件中实际报告的重置卡计数；HTTP 响应只有窗口额度头时不能推算卡片数量，缺失字段保持未知。页面为每个账号提供“查询卡片数量”按钮，复用 CPA 原有额度查询队列，单账号立即执行，无需 Codex CLI，不开启自动详情或兑换，不发送模型请求。

已取消每十五分钟轮询卡片详情。可选的“有卡片时自动补全详情”只在已观测到正数卡片、数量变化或上次详情失败需重试时补读；数量不变不会反复查询。开启自动使用后，新的可兑换用量观测或已知卡片的关注/最晚尝试到期边界会触发必要核实。补读串行并按账号至少间隔一分钟，避免连续事件造成请求堆积。服务仅返回数量或未提供详情时不按分钟反复索要相同详情；缺少到期时间保留未知，不猜测日期、不自动兑换。旧 poll_seconds 字段只为配置兼容保留，不再控制固定轮询。

默认关注一天内到期的卡，优先最早到期的一张；五小时或周窗口已用达到 80% 时可以兑换，最后三十分钟内则只要存在有用的已使用窗口就尝试。自然重置距离不足五分钟的窗口不作为兑换理由。执行前先查询额度、核实账号绑定、检查配置和其他后台发送占用。不能重置的窗口由官方返回 `nothingToReset`，不会创建模型请求来人为消耗额度。

兑换前持久保存操作 ID，HTTP 请求传入 `redeem_request_id` 和选定卡片的 `credit_id`（CLI 使用 `idempotencyKey`）；超时、响应丢失、重启后复用同一 ID 和同一张卡。明确返回 `reset` 或 `alreadyRedeemed` 后只做额度和卡片补读，不再次兑换；读到五小时和周额度均可用后，清除 CPA 对该账号的本地路由冷却并请求重新同步；已因额度耗尽而暂不可用的账号仍可核实和兑换，手动禁用始终阻止兑换。完成后显示“已兑换并查询额度”，不根据兑换回执构造新的倒计时。`noCredit`、`nothingToReset` 记录为本次未兑换。结果未知保留账号后台发送保护；关闭自动兑换后不会继续变更操作，已确认兑换的只读核实可以继续。

管理 API：`GET/POST /v0/management/codex-window-refresh/v2/scheduling` 使用 revision 比较保存；`GET .../reset-cards` 读取卡片与最近兑换记录。它们通过 CPA 管理认证，读取设置和打开页面不会查询上游或兑换。

接口依据：[CPA Scheduler](https://github.com/router-for-me/CLIProxyAPI/blob/90c447d3a8727d115aa7552ec93ce023736ed492/sdk/pluginapi/types.go#L520)、[Codex 配置](https://learn.chatgpt.com/docs/config-file/config-reference)、[官方 App Server 账号协议](https://learn.chatgpt.com/docs/app-server#8-earned-rate-limit-resets-chatgpt)。本地验证使用模拟宿主、HTTP 回执和兼容协议进程，未操作真实重置卡。

直接 HTTP 调用方式也可参照 [cpa-key-billing 实现](https://github.com/haowang02/cpa-plugin-key-billing/blob/main/internal/plugin/auth_quota_providers.go)。数量与详情接口核对：[官方客户端实现](https://github.com/openai/codex/blob/23934d31b15b1127c83535f84854e5009f7cd51d/codex-rs/backend-client/src/client/rate_limit_resets.rs)、[上游字段定义](https://github.com/openai/codex/blob/23934d31b15b1127c83535f84854e5009f7cd51d/codex-rs/backend-client/src/types.rs)。
