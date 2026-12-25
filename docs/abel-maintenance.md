# 个人 Fork 维护

主仓和原神子仓分别维护。两仓的 `origin` 指向 Abel-Liu 的同名 Fork，`upstream` 指向 MOPELotus。各自的 `main` 跟随上游，个人改动长期保留在 `abel`。

| 目录 | origin | upstream |
| --- | --- | --- |
| 主仓 | Abel-Liu/Lotus-Yunzai | MOPELotus/Lotus-Yunzai |
| `plugins/genshin` | Abel-Liu/Lotus-Yunzai-Genshin | MOPELotus/Lotus-Yunzai-Genshin |

主仓共 15 个子模块，仅原神改用个人 Fork，其余 14 个沿用上游来源和版本安排。`.gitmodules` 中的 `branch = abel` 供显式远端更新使用，常规初始化仍按主仓记录的提交检出。

首次整合提交 `ad87805` 保留了主仓锁定版本 `9d6465c` 的全部代码，并用 `ours` 策略合并原神上游 `8cd81ff` 的历史。该提交的 QQBot 代查原图功能依赖宿主的 `lib/adapters/qqbot-delegated-original.ts` 和测试辅助文件 `test/helpers/qqbot-execute-cross.ts`，主仓 `a284db8b` 和 `fe91ffbc` 均缺少这些文件。后续合并不会自动补回这项改动。若上游开始依赖它，先核对宿主接口及新版实现，再视需要单独移植并验证授权测试。日常同步不要照搬此次合并策略。

## 初始化与同步

```sh
git clone -b abel https://github.com/Abel-Liu/Lotus-Yunzai.git
cd Lotus-Yunzai
git remote add upstream https://github.com/MOPELotus/Lotus-Yunzai.git
git submodule update --init -- plugins/genshin
git -C plugins/genshin remote add upstream https://github.com/MOPELotus/Lotus-Yunzai-Genshin.git
git -C plugins/genshin switch abel
```

`bun run init` 用于初始化依赖和子模块，可能将子仓检出到锁定提交，进入分离头指针状态（detached HEAD）。开发前分别运行 `git status -sb` 和 `git -C plugins/genshin status -sb`。先保存未提交改动，再切到各自的 `abel`。首次克隆时可从各自的 `origin/abel` 建立跟踪分支，并按上表补齐远端。

1. 在两仓分别获取远端更新，用快进方式将各自的 `main` 同步至 `upstream/main`。若历史分叉，先查明原因。
2. 在主仓运行 `git ls-tree upstream/main plugins/genshin`，记下新版宿主锁定的原神提交。在原神子仓比较该提交、原神 `upstream/main` 和个人 `abel` 的差异，尤其检查共享接口与数据格式。优先满足宿主兼容性，再决定是否合入额外的原神更新。
3. 在原神 `abel` 合并并测试，先推送到子仓 `origin/abel`。确认远端含有目标提交后，再在主仓 `abel` 合并宿主更新，保留 `.gitmodules` 中的个人原神地址，更新 `plugins/genshin` 的提交指针（gitlink）。地址变化后执行 `git submodule sync -- plugins/genshin`。
4. 用 `git diff --cached --submodule=log` 核对暂存内容，确认原神指针与已推送的提交一致，检查其余子模块有无意外变动。完成主仓集成验证后再提交和推送。

## 原神数据导出

现有机器人支持登录后用 `#更新面板` 更新米游社全角色面板，用 `#原神导出面板` 导出面板文件。文件导出限好友私聊，显式指定的 UID 须属于当前游戏默认登录档案。详见[面板说明](user/panels.md)。

个人工具位于 `plugins/genshin/abel/`，可独立于机器人运行。V0.3 提供本机 Vue 网页和命令行入口，复用账号认证与战绩接口，采集本人国服角色、命座、天赋、面板属性和已装备的武器及圣遗物，按采集时间保存 JSON 和 Excel。网页可离线查看和导出已有快照。历史自动对比与定时采集尚未实现。

启动、验收范围和后续计划见[本地工具使用指南](abel-development.md)。维护时应区分本次返回与历史缓存、接口值与推算值，核对角色数量、天赋等级和装备词条。凭据、账号档案、原始响应和导出文件仅保存在本机，排除在 Git 之外，日志中不得输出凭据。
