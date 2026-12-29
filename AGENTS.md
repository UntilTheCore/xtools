# xtools 开发规则

<!-- feature-map:rules:start -->
## 功能地图（必读）

- 定位开发任务前，先查 [`docs/FEATURE_MAP.md`](docs/FEATURE_MAP.md)，沿任务条目找到入口、实现和测试。地图缺失或过期时，搜索源码核实并修正相关导航。
- 负责交付可提交变更的 agent 同时负责地图。业务行为、跨层契约、入口、文件归属或验证路径变化时，在同一次变更里更新受影响的功能说明或导航；方法签名不变也适用。只改内部实现且地图仍准确时，保持地图无差异。
- 覆盖范围见 `feature-map.config.json`。给新增业务文件明确归属；同质辅助文件可由已有的窄目录条目覆盖。共享文件只登记一次，其他板块使用链接。发现范围外的新源码目录时，判断是否纳入并说明；保留未受影响的条目及人工说明。
- 交付改动前，核对业务变更、地图与测试，并在根目录运行 `npm run check:map`。校验通过只证明结构有效；命令无法运行时说明未验证。不得靠放宽覆盖、扩大目录条目或删除仍适用的条目绕过报错。
<!-- feature-map:rules:end -->

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`UntilTheCore/xtools`), managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default triage vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. See `docs/agents/domain.md`.
