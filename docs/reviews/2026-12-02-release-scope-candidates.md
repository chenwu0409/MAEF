# 备料：账本发布范围的受控切换——候选清单与固定命令

> 这是一份**备料**：把「账本的发布范围指哪一块」这件事的候选方案、固定命令与代价摆清楚。**受控切换是负责人的决定**（`R-FIX-246`），助手**没有**改 `.sop/tasks.json` 的 `release` 字段，**没有**代裁。

## 一、现状（读出来的事实）

- `.sop/tasks.json` 的 `release` 字段：`id = "b1-s1-team-initialization"`，`required_task_ids = ["B1-S1"]`，`required_ac_ids = AC-015…AC-031`（17 条）。
- 伞卡 `B1-S1` 的状态是 **`blocked`**、`verification = blocked`；它自己挂着那 17 条 AC。
- 账本一共 107 张卡：已完结 42、进行中 50、受阻 11、计划中 4。**已完结且验证通过的是 42 张**，它们覆盖 **61 条 AC**。
- **现状的问题**：发布范围要求的 17 条 AC 里，只有 **2 条**（`AC-021`、`AC-025`）被任何一张「已完结并验证」的卡覆盖；其余 15 条只挂在伞卡上，而伞卡本身是 `blocked`。也就是说，**按现状，这个发布范围已经不是一个「交付并验证过的东西」的集合**——它指着阶段一（起步阶段）的旧准备包。

## 二、切换有一条**固定命令**（助手已读出来，不新造流程）

```
python .sop/runtime/sop.py release open <新的 release.id> --task <卡号> [--task <卡号> …] [--apply]
```

它的行为（读 `sop.py` 的 `release_project` 得到的）：

| 行为 | 说明 |
|---|---|
| 不加 `--apply` | **只预览**：打印新范围、由所选卡片自动推出的 `required_ac_ids`、上一版范围、以及被移出范围且**未完成**的卡片。**不写文件。** |
| 加 `--apply` | 写入 `.sop/tasks.json`：把上一版范围存进 `release_history`（标 `superseded_at` / `closed_as = scope_replaced`），并替换当前 `release`。 |
| `required_ac_ids` | **由所选卡片的 `ac_ids` 自动推出**，不用手写。 |
| 移出范围的未完结卡 | 必须有 `delivery_disposition = backlog`，且 `defer_reason`、`owner`、`next_action` 三个字段都非空，否则**拒绝写入**（报「移出本次范围的未完成任务缺少 backlog 决定」）。 |
| 新的 `release.id` | 必须与当前及历史里的 id 都不同（不能覆盖历史版本）。 |

这条命令**本来就在固定门禁的运行时里**，不需要新代码、不需要改契约。

## 三、四个候选（按「发布范围指哪一块」划）

### 候选一：不动（保持旧准备包）

- 内容：`required_task_ids = ["B1-S1"]`、`required_ac_ids = AC-015…031`。
- 好处：不改任何东西。
- 代价：发布范围与实际交付**对不上**（伞卡 blocked、15/17 条 AC 没有已验证的卡覆盖）；这一条风险**继续挂着**。

### 候选二：按「已交付并验证」切（**建议**）

- 内容：所选卡片 = **42 张已完结且验证通过的卡**；`required_ac_ids` 由它们自动推出（**61 条**）。
- 好处：发布范围＝**真的交付并验证过的东西**，门禁判得绿，读者也不会误以为阶段一还没做完。
- 代价：范围里**没有**「进行中」的工作（那部分继续留在账本里，靠卡片状态看）；伞卡 `B1-S1` 的 `blocked` 状态**仍然不对**（那是另一条要负责人裁定的账本改动，见第五节）。
- 预览命令（逐张列出 42 个 `--task`）：

  ```
  python .sop/runtime/sop.py release open b1-s1-verified-2026-12 --task B1-S1-O --task … （42 张）
  ```

  （助手已把 42 张卡的清单备好，见本文件第五节的清单；**执行要负责人点头**。）

### 候选三：按「阶段四产品故事」切

- 内容：所选卡片 = 阶段四那 23 张（`B1-S1-AR`…`B1-S1-CT`），自动推出 **45 条 AC**。
- 好处：发布范围＝产品化阶段的那个故事，方向清楚。
- 代价：**这 23 张里有 10 张还没完结**（未完结卡：阶段四的其余那些）。切过去以后，门禁会如实反映「这个范围还没做完」——这正是它该说的，但也意味着**现在切会判红**。所以它适合在阶段四收口之后切，不适合现在切。

### 候选四：两段式（**建议的路线**）

1. **现在**：切到候选二（已交付并验证的那 42 张）——发布范围先与事实对齐。
2. **阶段四收口后**：再切到候选三（阶段四的产品故事）——发布范围跟着产品故事走。
3. 每一次切换都走上面那条固定命令，先预览再 `--apply`，旧范围自动进 `release_history`。

## 四、切之前必须先解决的一件（否则 `--apply` 会被拒）

被移出范围而**未完成**的卡片，必须有三样东西：`delivery_disposition = backlog`、`defer_reason`（为什么先放着）、`owner`（谁负责）、`next_action`（下一步做什么）。

- 助手已读：**当前发布范围里只有伞卡 `B1-S1` 一张卡**，而它**已经**带齐了那三样（`delivery_disposition = backlog`、`defer_reason`／`owner`／`next_action` 都非空）。**所以按候选二切换时，这一条不会挡住写入。**
- **但伞卡的状态仍与事实不符**：`status = blocked`／`verification = blocked`，而它底下的工作大部分已交付并验证（路线图阶段一的「当前缺口」第二条）。它的 `defer_reason` 讲的是**另一件事**（原生会话身份在本地阶段不做），不是「为什么发布范围里不再要这张伞卡」。要不要顺手把伞卡状态改成与事实相符，是**另一次账本改动**，同样属负责人裁定，助手不代改。
- 助手**不代填**那三样字段里属于负责人判断的内容（`defer_reason` 里的取舍理由、`owner` 的归属），**不代裁**这次切换。

## 五、助手备好的清单（不执行）

**候选二所选的 42 张卡**（账本里 `status = done` 且 `verification = passed` 的全部）：

```
B1-S1-O  B1-S1-P  B1-S1-V  B1-S1-Y  B1-S1-Z  B1-S1-AA  B1-S1-AB  B1-S1-AC  B1-S1-AD
B1-S1-AF  B1-S1-AK  B1-S1-AL  B1-S1-AM  B1-S1-AN  B1-S1-AO  B1-S1-AQ  B1-S1-BB  B1-S1-BC
B1-S1-BH  B1-S1-BI  B1-S1-BJ  B1-S1-BK  B1-S1-BL  B1-S1-BM  B1-S1-BN  B1-S1-CA  B1-S1-CB
B1-S1-CC  B1-S1-CD  B1-S1-CF  B1-S1-CG  B1-S1-CH  B1-S1-CI  B1-S1-CJ  B1-S1-CM  B1-S1-CN
B1-S1-CS  B1-S1-CU  B1-S1-CV  B1-S1-CW  B1-S1-CX  B1-S1-CZ
```

**伞卡 `B1-S1`**（被移出范围的那一张）：现在 `status = blocked`、`verification = blocked`；它在账本里挂着阶段一的 17 条 AC。切范围之前，它的 `delivery_disposition`／`defer_reason`／`owner`／`next_action` 要先补齐（内容由负责人定，助手不代填）。

## 六、这一轮助手没做的事（如实登记）

- **没有改** `.sop/tasks.json` 的 `release` 字段，**没有跑** `release open`（哪怕是预览），**没有**动 `release_history`。
- **没有代裁**这次受控切换（`R-FIX-246` 仍在等负责人裁定）。
- **没有**改伞卡 `B1-S1` 的状态与三个 backlog 字段。
- 没有 Git 写入。
