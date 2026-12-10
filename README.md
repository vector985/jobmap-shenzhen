# JOBMAP · 深圳生医工实习地图

在深圳高德地图上查找生医工相关实习，包括医疗企业、科研机构和适合有相关技能经验的跨行业岗位。地图上方可按区快速切换，筛选支持工作方向、工作区、学历、公司类型、每周可到岗天数和已标明薪资金额。已选条件可以逐项移除。工作区只匹配明确写出该区的岗位，点「另看仅注明深圳」可单独浏览尚未披露行政区的岗位。岗位卡片显示招聘原帖披露的薪资及实习安排。

支持「生物医学工程 / 生医工 / BME」、心电与 ECG 等同义词检索。专业匹配筛选中的「明确招收生医工」取决于招聘原文的专业依据，医疗方向、技能相关、跨专业属于导航分类。默认优先展示专业明确的岗位，简历匹配时优先使用命中技能数。薪资排序按日、小时、月分组，各组按薪资下限降序。最近新增依据本站初次观察日期，旧数据缺少该字段时取最早可用的核查记录。

同一机构的同名职位合并到一组，展开后可查看不同编号和投递入口。打开详情可收藏、复制岗位链接，或复制门户检索词。分享链接携带岗位编号及公开筛选条件，不包含简历和收藏数据。

选择公司点位可同时查看岗位和公司地址。密集点位可点开选择机构。点位代表公开办公地点，不一定是具体实习工位。没有可靠点位的机构仍可在公司列表中找到。地铁信息取自[高德深圳地铁图](https://map.amap.com/subway/index.html?&4403)，距离由站点与办公参考点的坐标估算。深圳理工大学采用[校方注明的邻近车站](https://www.suat-sz.edu.cn/info/1590/4540.htm)作为参考点。

收藏的岗位编号保存在当前浏览器中。简历匹配在浏览器内提取技能关键词，再按岗位命中的关键词数排序。关闭匹配窗口时清空输入原文，刷新后退出匹配。

## 企业收录口径

企业目录优先收录在深圳设有业务、累计员工规模在 1000 人以上的公司。按公司或集团整体雇员人数核对，深圳本地人数通常未单独披露。规模分档链接指向公司披露、上市公司资料或招聘单位信息，统计口径和披露时间各有差异。华大集团的千人规模依据为旗下华大基因的雇员数据。高校、科研院所单列。

公司页标注“仅入口”时，列表提供可访问的招聘入口和相关方向，岗位总数仅计算具体实习记录。点击公司可核查规模来源。企业资料的 `size` 保存人数参考值、依据链接及核对日，`office` 记录深圳地址或业务依据。暂不符合口径的历史条目标记为 `archived`，不再发布或参与每日检查。新增点位中按邻近地铁站标注的记录在公司卡片中单独说明。

## 本地预览

```powershell
npm ci
npm run build
npm run dev
```

打开 [本地地图](http://127.0.0.1:4173/)。`/shenzhen-bme/` 是同一页面的分享地址。构建只会输出这两个入口及页面所需资源。

## 岗位维护

- [深圳实习目录](data/shenzhen-bme-internships.json) 保存岗位、招聘原文、工作地点、专业要求、申请方式和核对日期。只确认到深圳市的岗位在列表里显示「深圳」，数据的 `district` 为空。
- [企业目录](data/shenzhen-bme-employers.json) 保存公司类型、别名与招聘入口。带 `catalog` 的公司使用相应的 [官方采集来源](data/official-sources.json)。
- [机构地图点位](data/shenzhen-employer-locations.json) 以企业目录 ID 关联公开办公地址。参考位置使用与底图一致的 GCJ-02 经纬度，约到街区或园区。小窗显示地址出处、招聘入口及高德地图查看链接。工作区筛选仍按岗位资料中的工作区计算。
- 工资字段 `pay` 包含最小金额 `min`、最大金额 `max` 和计薪单位 `period`。日薪、时薪和月薪按原文保留单位。每日更新检查实习僧同一岗位原帖的公开薪资栏。
- 学历最低门槛用 `level`，明确不限学历用 `0`。岗位明确限制学历阶段时填 `maxLevel`，原文明确接受例外时填 `exceptionLevel`。学历要求尚未确认的记录只在「不限学历」下展示。
- 源页面列出截止日时填写 `deadline`，页面会按北京时间在截止日后隐藏该条目。其他记录需要人工复查。
- 配置 `snapshotCompany` 和岗位编号的记录使用相应官方门户快照。可运行 `npm run crawl:official -- mindray` 更新迈瑞快照，再重新构建。
- 深圳行政区划数据来自阿里云 DataV GeoAtlas。页面使用系统仿宋和 Times New Roman。界面图标来自 [Tabler Icons](https://github.com/tabler/tabler-icons)，构建时将其 MIT 许可一同输出。机构图标来自各单位官方网站或招聘站点，缺少图标时显示简称首字。

## 每日更新

`python scripts/update_site.py` 是供服务器和本地手动运行的更新入口。它调用现有 Node.js 招聘来源采集器，核对更新结果，再由现有构建程序生成 `dist/`。已有的 Codex 本地自动化仍按北京时间 08:00 运行 `npm run update:daily`。

- 迈瑞和新产业用北森目录，大疆和开立用各自官网链接的 Moka 目录。自动新增仅采用官方目录中明确标为在招实习、列明深圳工作地点且符合本站方向的岗位。
- 飞利浦和西门子医疗读取官网深圳搜索结果。华为读取校招实习目录，阿里读取研究型和项目型实习批次，字节读取深圳日常实习研发目录，腾讯读取校招日常实习目录。
- Moka、华为、阿里及字节的公开目录通过 Playwright 读取。Windows 默认使用本机 Edge，Linux 安装 Chromium 可用 `npx playwright-core install --with-deps chromium`。分页未读完时保留未查到的旧记录。
- `data/cache/bme-daily.json` 保存各来源的最近尝试、成功快照和职位状态。采集失败保留上一份成功快照。职位页面明确标记下线时，重新构建会隐藏该记录。

- 北森目录读取地点和学历字段。华大、传音、亚辉龙等新增北森来源搜索实习，并检查记录更新时间。荣耀读取实习生表格，百度、影石、安克和小米复查已登记的岗位详情链接。仅登记了招聘首页的其他企业每日检查入口，不能据此推断有岗位在招。
- 运行 `npm test` 检查企业人数下限、归档、招聘来源与岗位提取。新公司应先核对官网或年报、深圳业务和招聘入口，再填写企业目录。

## 上线后自动更新

[GitHub Pages 工作流](.github/workflows/jobmap-pages.yml) 在默认分支按北京时间每天 08:15 触发，也可手动触发。它在云端采集和构建，再部署静态文件。基线快照供首次构建使用，跨次运行的招聘快照和链接状态保存在 `jobmap-state` 分支。快照保存岗位链接及筛选字段，工作流只部署 `dist/`。每次发布前，工作流用 Chromium 在桌面和手机视口运行端到端测试。GitHub 调度可能延迟，实际运行时间见 Actions。

### 运行摘要与异常处理

- 在 Actions 的运行摘要查看各岗位源的完整性、连续不完整次数、上次完整时间（UTC）、公开岗位数与增减。首次建立清单时不把存量岗位计为新增。最近 30 次通过检查的记录保存在 `jobmap-state` 分支 `state.json` 的 `report.history`。
- 单个来源连续两轮未完整更新，或此前至少 3 条的来源减少一半以上，产生 GitHub Actions 警告。未能核实的旧岗位沿用上次核查时间。已删除或已下线的岗位会隐藏，原文明确结束且自动程序无法识别的记录可手动填写 `closedOn`。
- 完整更新的岗位源低于 60%、公开岗位数量为零、较上次通过检查的清单减少超过 30%，或桌面及手机测试失败时，停止发布并保留原站。检查运行日志和原始招聘页，修正来源解析或确认真实变化后再运行。阈值集中在 `scripts/update_site.py` 的 `assess_refresh`。
- 自动提取的任职要求以原文中出现的背景、技能和毕业届别为依据，不把未列出的待遇补为估算值。读取到网页、发现投递入口、岗位已关闭分别统计。

首次启用时，把项目提交到 GitHub 仓库的默认分支，在 `Settings → Pages → Build and deployment` 中选择 `GitHub Actions`，然后在 `Actions` 手动运行 `Refresh and publish JobMap`。仓库策略需允许工作流更新 `jobmap-state` 分支。工作流会在部署记录里显示站点地址。使用其他托管服务时，可以在固定工作目录定时运行 `python scripts/update_site.py`，每次成功后发布 `dist/`，并在运行之间保留 `data/official/` 和 `data/cache/bme-daily.json`。

## 验证

`npm test` 检查专业检索、薪资、采集分页、保留旧快照、工作地点判定和多岗位公告。`python -m unittest discover -s scripts -p 'test_*.py'` 检查连续失败、恢复和异常拦截。`python scripts/update_site.py --check-ui` 可在本地执行含界面测试的完整更新。在预览运行时，`node scripts/shot.mjs` 检查桌面和手机的筛选、收藏、简历匹配、岗位详情与地图点位，并生成截图。通过 `BASE` 选择测试地址，`SHOTS` 指定截图目录。在正式站点测试时还会检查高德地图初始化。

| 桌面 | 手机 |
| --- | --- |
| ![深圳生医工桌面](docs/shots/desktop-company.png) | ![深圳生医工手机](docs/shots/mobile-company.png) |

## 高德底图

GitHub Pages 使用高德 JS API 2.0 的浅色道路底图。为了遵守域名白名单，本地回环地址使用备用行政区底图。机构点位使用原有的 GCJ-02 坐标，随地图平移、缩放。缺少配置、SDK 加载失败或地图初始化超时的访问会使用静态底图。

1. 在高德控制台给 Web 端 JS API Key 添加 `vector985.github.io` 域名白名单。
2. 在 Cloudflare Workers 创建 Worker，使用 [代理代码](deploy/amap-worker.mjs) 替换默认脚本。给 Worker 设置 `AMAP_WEB_KEY` 变量和 `AMAP_SECURITY_CODE` 类型为 Secret。代理只接收当前 Pages 域名对应的地图请求。也可以使用同等功能的 HTTPS 高德安全代理。
3. 在 [GitHub 仓库的 Actions 变量](https://github.com/vector985/jobmap-shenzhen/settings/variables/actions) 添加 `JOBMAP_AMAP_KEY` 和 `JOBMAP_AMAP_SERVICE_HOST`。后者形如 `https://<worker>.<account>.workers.dev/_AMapService`。再次运行发布工作流。网页只接收 Web 端 Key 和代理地址，安全密钥保存在代理端。

[高德安全代理文档](https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode) · [Cloudflare Workers 密钥配置](https://developers.cloudflare.com/workers/configuration/secrets/)

## 公众号登录

`/wechat-preview/` 可先体验只读首屏。访客可看到当日岗位摘要与公司点位，点击页面或用键盘选择「微信登录」会打开登录窗。配置好公众号后，用户扫码关注，在公众号对话中发送「登录」，把收到的 8 位验证码填回网页。验证码有效期 5 分钟，一次兑换后失效。登录保留在当前标签页，最长 24 小时。收到取消关注事件时服务端撤销该用户的验证码和会话，已打开的页面会在切回或下一次分钟检查时重新锁定。收藏按浏览器和账号区分。

### 接入自己的公众号

1. 登录微信公众平台，在账号信息中下载公众号二维码，保存为 `data/wechat-account.png`。构建时也可用 `JOBMAP_WECHAT_QR_FILE` 指定 PNG 原图。打开「设置与开发 → 基本配置」或「开发接口管理」，查看服务器配置状态。如果已有服务器或第三方托管，先确认现有消息的处理方；直接更换 URL 会改变原业务的消息路由。此实现可作为独立回调，也可由原服务器原样转发微信签名的加密请求并返回 Worker 响应。[微信公众平台](https://mp.weixin.qq.com/) · [消息推送配置示例](https://docs.cloudbase.net/workflow/tutorial/wxmsg/section-1)
2. 在项目目录执行 `npx wrangler deploy --config deploy/wrangler-auth.jsonc`，记下输出的 HTTPS 地址。这是独立的登录 Worker，配置文件同时创建 SQLite Durable Object。打开 Cloudflare 后台该 Worker 的「Settings → Variables and Secrets」，填写下表后部署设置。[Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

   | Worker 设置 | 填写内容 |
   | --- | --- |
   | `WX_APP_ID` | 自己公众号的 AppID |
   | `WX_TOKEN`（Secret） | 与公众号服务器配置一致的 Token |
   | `WX_AES_KEY`（Secret） | 与公众号一致的 43 位 EncodingAESKey |
   | `MAP_PUBLISH_TOKEN`（Secret） | 密码管理器新生成的至少 32 字节随机发布密钥，同时存入 GitHub Actions 同名 Secret |
   | `WX_APP_SECRET`（可选 Secret） | 已关注多时的用户首次登录时，可通过用户信息接口核验。账号须有接口权限，调用端须满足微信 IP 白名单要求。缺少接口权限时，系统只能识别接入以后实际收到的关注事件。 |

3. 在公众号的服务器配置中填写 `https://你的登录Worker域名/wechat`，填入相同的 Token 和 EncodingAESKey，选择「安全模式」，保存并启用。用微信扫码关注并发送「登录」，应在公众号对话里看到验证码。服务器会处理这条消息，后台无需填写固定的关键词回复。
4. 在 GitHub 仓库设置中添加 Actions 变量 `JOBMAP_AUTH_ORIGIN`，值为登录 Worker 的 HTTPS 根地址，添加上表的发布密钥。提交二维码后运行 `Refresh and publish JobMap`。在 `/wechat-preview/` 用真实微信账号完成登录、打开一个岗位、退出，再用一个已关注的老账号测试。[Actions 变量](https://github.com/vector985/jobmap-shenzhen/settings/variables/actions) · [Actions 密钥](https://github.com/vector985/jobmap-shenzhen/settings/secrets/actions)
5. 通过实测后，将 Actions 变量 `JOBMAP_AUTH_REQUIRED` 设为 `true`，再运行一次发布工作流。首页和 `/shenzhen-bme/` 都会使用只读首屏。每天更新时，工作流先将对应版本的完整页面上传到 Worker，成功后再发布 Pages。Worker 验证会话后才返回完整内容。公开仓库中的招聘原始素材仍可公开访问。
