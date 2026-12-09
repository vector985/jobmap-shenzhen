# JOBMAP · 深圳生医工实习地图

在深圳高德地图上查找生医工相关实习，包括医疗企业、科研机构和适合有相关技能经验的跨行业岗位。地图上方可按区快速切换，筛选支持工作方向、工作区、学历、公司类型、每周可到岗天数和已标明薪资金额。已选条件可以逐项移除。岗位卡片显示招聘原帖披露的薪资及实习安排。

选择公司点位可同时查看岗位和公司地址。点位代表公开办公地点，不一定是具体实习工位。没有可靠点位的机构仍可在公司列表中找到。地铁信息取自[高德深圳地铁图](https://map.amap.com/subway/index.html?&4403)，距离由站点与办公参考点的坐标估算。深圳理工大学采用[校方注明的邻近车站](https://www.suat-sz.edu.cn/info/1590/4540.htm)作为参考点。

收藏的岗位编号保存在当前浏览器中。简历匹配在浏览器内提取技能关键词，再按岗位命中的关键词数排序。关闭匹配窗口时清空输入原文，刷新后退出匹配。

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

## 上线后自动更新

[GitHub Pages 工作流](.github/workflows/jobmap-pages.yml) 在默认分支按北京时间每天 08:15 触发，也可手动触发。它在云端采集和构建，再部署静态文件。基线快照供首次构建使用，跨次运行的招聘快照和链接状态保存在 `jobmap-state` 分支。快照保存岗位链接及筛选字段，工作流只部署 `dist/`。全部官方目录读取失败时，站点继续提供上一次部署的版本。

首次启用时，把项目提交到 GitHub 仓库的默认分支，在 `Settings → Pages → Build and deployment` 中选择 `GitHub Actions`，然后在 `Actions` 手动运行 `Refresh and publish JobMap`。仓库策略需允许工作流更新 `jobmap-state` 分支。工作流会在部署记录里显示站点地址。使用其他托管服务时，可以在固定工作目录定时运行 `python scripts/update_site.py`，每次成功后发布 `dist/`，并在运行之间保留 `data/official/` 和 `data/cache/bme-daily.json`。

## 验证

`npm test` 检查采集分页、保留旧快照、工作地点判定和多岗位公告。在预览运行时，`node scripts/shot.mjs` 检查桌面和手机的筛选、收藏、简历匹配、岗位详情与地图点位，并生成截图。通过 `BASE` 选择测试地址，`SHOTS` 指定截图目录。在正式站点测试时还会检查高德地图初始化。

| 桌面 | 手机 |
| --- | --- |
| ![深圳生医工桌面](docs/shots/desktop-company.png) | ![深圳生医工手机](docs/shots/mobile-company.png) |

## 高德底图

GitHub Pages 使用高德 JS API 2.0 的浅色道路底图。为了遵守域名白名单，本地回环地址使用备用行政区底图。机构点位使用原有的 GCJ-02 坐标，随地图平移、缩放。缺少配置、SDK 加载失败或地图初始化超时的访问会使用静态底图。

1. 在高德控制台给 Web 端 JS API Key 添加 `vector985.github.io` 域名白名单。
2. 在 Cloudflare Workers 创建 Worker，使用 [代理代码](deploy/amap-worker.mjs) 替换默认脚本。给 Worker 设置 `AMAP_WEB_KEY` 变量和 `AMAP_SECURITY_CODE` 类型为 Secret。代理只接收当前 Pages 域名对应的地图请求。也可以使用同等功能的 HTTPS 高德安全代理。
3. 在 [GitHub 仓库的 Actions 变量](https://github.com/vector985/jobmap-shenzhen/settings/variables/actions) 添加 `JOBMAP_AMAP_KEY` 和 `JOBMAP_AMAP_SERVICE_HOST`。后者形如 `https://<worker>.<account>.workers.dev/_AMapService`。再次运行发布工作流。网页只接收 Web 端 Key 和代理地址，安全密钥保存在代理端。

[高德安全代理文档](https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode) · [Cloudflare Workers 密钥配置](https://developers.cloudflare.com/workers/configuration/secrets/)
