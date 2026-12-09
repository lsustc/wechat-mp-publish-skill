# cli-contract · 第三方 CLI / MCP 能力契约巡检与防坑清单

> 配套公众号 **《炭黑AI工坊》** 实战拆解：《抖音官方CLI 4天连砍写接口：Agent防坑实录》。
> 核心源码与清单 **100% 公开直给，绝不卡关注**。

## 文件说明
- `check-cli-contract.mjs`：零依赖 Node 18+ 第三方 CLI 能力契约巡检脚本，校验目标 CLI 版本与必选子命令，缺命令立即以 `exit 2` 熔断并输出 `capability-snapshot.json`。
- `cli-defense-checklist.md`：4 维第三方 CLI / MCP 接入红线自检清单（立项契约闸门、鉴权与幂等、CI 自动熔断、7 天净收益止损）。

## 快速运行
```bash
# 示例：核验 douyin-open-cli 必选子命令
node check-cli-contract.mjs douyin-open-cli "auth,video,user,self"

# 检测上游是否删除了写接口（缺失时 exit 2 熔断）
node check-cli-contract.mjs douyin-open-cli "auth,video,publish"
```
