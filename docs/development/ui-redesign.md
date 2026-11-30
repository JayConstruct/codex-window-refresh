# Codex 调度台 UI 重构

本次修改以用户确认的图片为视觉依据，保留 V2 原有任务、认证、草稿、版本冲突和未知发送防重规则。页面名称改为“Codex 调度台”；这只是显示名称，插件 ID、管理 API 前缀和安装入口保持原有契约。

## 页面结构

顶部导航依次为总览、账号、自动化、项目调度、运行记录、设置。自动化包含额度查询、窗口唤醒、重置卡、模型与提示词；运行记录包含用户请求、插件调用、分流分析、任务记录。窄屏保持导航横向滚动，数据表在自己的滚动容器内展示。

运行记录的用户请求与插件调用后续按 [CPA Key Billing 请求事件页面](https://github.com/haowang02/cpa-plugin-key-billing/blob/main/internal/plugin/web/request-events.js) 调整为全宽紧凑表格，沿用调度台三种主题。API Key、模型、执行账号、结果、耗时及已报告 Token 分列，支持列显隐、固定表头和每页 20／50／100 条。原常驻详情改为按需加载的原生弹窗，保留分流证据、逐次尝试、API Key 名称编辑及关联任务入口；关闭恢复行焦点，刷新保留展开状态。参考页的费用、TPS 等字段没有对应证据，不添加推算数据。本文旧截图记录初版分栏布局，当前事件表截图可通过 `CWR_RECORDS_ONLY=1 make v2-panel-browser-check` 生成。

总览展示已核实可用窗口、等待重置、后台任务和需要关注的事项。容量分母为未手动禁用的账号；灰色分段表示其他未计入可用容量的账号，并不把所有账号都判定为额度未知。账号页的可用筛选与后端容量使用同一证据规则，排序在全池执行后分页。

总览按可用、耗尽和待核实状态进入上游账号表，执行中、排队及未知结果分别进入对应的任务筛选。完整账号表固定在“账号 → 上游账号”。自动化子页各有自己的页面标题。设置首页使用 `#/settings`，其下的 `display`、`connection`、`runtime` 和 `directory` 分别展示显示偏好、CPA 连接、运行诊断和功能索引。子页支持直接访问和历史导航，地址保留 CPA 的原部署前缀。项目调度可按选中的已保存项目查看用户请求和分流分析。

项目调度和重置卡仍使用同一配置版本及一次保存。保存栏按两页草稿与已保存配置的实际差异列出变更范围，展开后显示字段和项目匹配明细。版本冲突或结果未确认时保留草稿，通过只读核实入口处理。

## 视觉依据

下表保留初版布局对照。当前入口见[面板指南](../user/panel.md#页面与操作)；本页末尾的浏览器检查会生成当前页面、功能索引及跨页保存预览。

| 页面 | 设计图片 | 实现截图（本地示例数据） |
| --- | --- | --- |
| 总览 | [overview.png](../design/ui/overview.png) | [总览](../design/ui/preview/overview.png) |
| 账号 | [accounts.png](../design/ui/accounts.png) | [账号](../design/ui/preview/accounts.png) |
| 额度查询 | [automation-query.png](../design/ui/automation-query.png) | [额度查询](../design/ui/preview/query.png) |
| 窗口唤醒 | [automation-wake.png](../design/ui/automation-wake.png) | [窗口唤醒](../design/ui/preview/wake.png) |
| 重置卡 | [automation-cards.png](../design/ui/automation-cards.png) | [重置卡](../design/ui/preview/cards.png) |
| 模型与提示词 | [automation-models.png](../design/ui/automation-models.png) | [模型与提示词](../design/ui/preview/models.png) |
| 项目调度 | [projects.png](../design/ui/projects.png) | [项目调度](../design/ui/preview/scheduling.png) |
| 任务记录 | [tasks.png](../design/ui/tasks.png) | [任务记录](../design/ui/preview/records-tasks.png) |
| 设置 | [settings.png](../design/ui/settings.png) | [设置](../design/ui/preview/diagnostics.png) |
| 插件调用 | [plugin-calls.png](../design/ui/plugin-calls.png) | [插件调用](../design/ui/preview/records-plugin.png) |
| 用户请求 | [user-requests.png](../design/ui/user-requests.png) | [用户请求](../design/ui/preview/records-users.png) |
| 分流分析 | [routing-analysis.png](../design/ui/routing-analysis.png) | [分流分析](../design/ui/preview/records-analysis.png) |

图片中的示例数据仅用于设计与本地浏览器测试；生产页面读取真实后台数据，缺失数据保留为空、未知或未采集。不同账号名称、提示词、任务数量及实际视口会使内容自然变化。视觉对照基准为 1586 × 992 桌面视口，另检查手机、纯白及深色主题。

补充预览：[手机总览](../design/ui/preview/mobile-overview.png)、[手机用户请求](../design/ui/preview/mobile-history.png)、[纯白主题](../design/ui/preview/white-overview.png)、[深色主题](../design/ui/preview/dark-overview.png)。[截图检查结果](../design/ui/preview/review.json)保存各页视口、主题、页面溢出及浏览器错误检查记录。

## 数据与部署

新增业务请求及逐次执行观测使用 schema 12。升级前保存一致数据库备份；旧后台不能直接打开新库。原生接入层新增流量记录路由及页面资源，需要更新接入层并重启 CPA，不能只替换后台页面。

用户请求、上游尝试、已报告用量和换号恢复分别统计。分流原因来自当时记录；身份或因果关系缺失时不按时间猜测。调用方标识不是自然人计数。插件调用记录基于已保存的操作及响应证据，旧数据不能还原完整网络尝试。详细边界见 [架构说明](architecture.md) 与 [面板指南](../user/panel.md)。

## 验证

`make check`、`make panel-check` 和 `make v2-smoke` 覆盖后端、前端和原生假宿主链路。`CWR_DESIGN_REVIEW=1 node scripts/v2-panel-browser-check.mjs` 以本地假服务生成桌面、手机及三种主题的截图，包括设置首页及四个子页，并将布局结果写入 `review.json`。测试检查直达、刷新、前进后退、可见控件、页面溢出、控制台错误及只读访问。可用 `CWR_SCREENSHOT_DIR` 指定输出目录。正常浏览器检查还验证草稿、版本冲突、启停状态核实、模型请求幂等，以及同值轮询不替换 DOM 或丢失焦点。测试不会使用真实账号或调用真实上游模型。
