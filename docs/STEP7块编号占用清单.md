# STEP7 DB 与 FC 编号占用清单

当前编号依据《DB与FC映射关系表.xlsx》「对应」H:M 列。下方 GMS/GDS 符号表为历史工程记录。工程实际占用以目标 CPU 的完整块清单为准。

## DB 工具

| 工具 | 修改或新增的 DB | 编号来源和容量 |
| --- | --- | --- |
| IO 注释同步 | 更新上传源码中的 DI/DO 声明注释，可调整模块声明和初值 | 保留上传源码的 DB 编号。GMS、GDS 样例均以 DB3 存 DI、DB4 存 DO。 |
| DET 块注释写入 | 写入非 UDT DET 注释，补齐或扩展整块 | 普通 DET 使用 DB60–99，O2 使用 DB54–59。旧 O2 DB89 迁移至 DB59。每块 1 个 SPARE 加最多 80 个 DET。 |
| UDT 数据块注释写入 | 写入 UDT 注释，补齐或扩展整块 | 按设备类型校验下表号段，容量沿用源码模板。 |

| 设备类型 | 主用 DB | 预留 DB |
| --- | --- | --- |
| 普通 DET | DB60–79 | DB80–99 |
| DET_O2 | DB59 | DB54–58 |
| EMO | DB121 | DB122–129 |
| EQ / SEI | DB130 | 无 |
| UVIR | DB161 | DB162–169 |
| PT / HT / TT | DB171 | DB172–179 |
| VG / PSG | DB181 | DB182–189 |
| LAU | DB201 | DB202–209 |
| FAN / EEF，MJ / ACS，PA / PAS / GB | 分别为 DB211、DB212、DB213 | 三类共享 DB214–219 |
| GE | DB221–250 | 无（DB/FC 号位预留至 250） |

映射表未分配 DET_TAPE 和 FM 的 DB 号段。DET DB 工具跳过通讯表的 TAPE 数据，导入 TAPE 源码时中止。UDT 工具遇到没有号段的类型时中止。

源码依据：[IO 注释同步](../src/components/tools/IOSyncTool.tsx) · [DET DB](../src/components/tools/DETSyncTool.tsx) · [UDT DB](../src/components/tools/UDTSyncTool.tsx) · [已有 DB 结构体补齐](../src/components/tools/Step7DbStructureCompletion.ts)

## FC 工具

| 工具 | 外层 FC 编号 | 内部调用 | 结构体 DB 与固定地址 |
| --- | --- | --- | --- |
| DET、DET_O2、DET_TAPE | 普通 DB/FC60–99，氧气 DB/FC54–59，取通讯 F 列 DB 同号；TAPE 由工程指定 F 列可用编号。每块最多 80 个网络。 | FC101、102、103、104、106、107、108、110；氧气斜率 FC109 | DB 与外层 FC 同号，SPN_LO/+28、SPN_HI/+32。DET 的 LAU/GE 空接口分别使用 DB201.SPARE/DB221.SPARE。 |
| EMO | FC121 | FC120 | DB121，扩展预留 DB122–129。NC/NO 使用 DB3。 |
| LAU | FC201 | FC200 | DB201，扩展预留 DB202–209。Q 转 DB4，TEST 转 DB3，缺 TEST 用 DB5.DBX 0.0。 |
| GE、风机、门禁、广播 | GE FC221–250，每 300 个一组，预留至 GE9000；FC220 为总控。风机 FC211、门禁 FC212、广播 FC213。 | 每个设备网络唯一调用 FC210（旧 FC211 迁移） | 通讯 D 列决定实际 DB。GE 的 D 列 DB 必须与所属外层 FC 同号；GE 使用 DB221–250；风机/门禁/广播主 DB211/212/213，可按映射使用共享 DB214–219。B 列取消行无需 D 列。 |
| VG／PSG | FC181–189 | FC180 | DB181–189，通讯 D 列给出实际 DB，旧 DB17 迁移到 DB181。 |
| PT／HT（TT） | FC171–179，每块最多 200 网络。 | FC170 | DB171–179，通讯 D 列给出 DB 与起始字节，旧 DB30 迁移到 DB171。 |
| EQ、UVIR | EQ FC130，UVIR FC161，目前无专项 FC 工具。 | EQ FC131/132，UVIR FC160 | DB130、DB161，UDT 工具支持明确旧号的迁移。 |

源码依据：[DET FC](../src/components/tools/DetectorFCSyncTool.tsx) · [EMO FC](../src/components/tools/EMOSyncTool.tsx) · [LAU FC](../src/components/tools/LAUSyncTool.tsx) · [GE FC](../src/components/tools/GESyncTool.tsx) · [VG FC](../src/components/tools/VGSyncTool.tsx) · [PT/HT FC](../src/components/tools/PTHTSyncTool.tsx)

### 固定 DB 地址

| DB | 当前写入的引用 |
| --- | --- |
| DB3 | I 区数字输入镜像，供 EMO、LAU TEST、DET 数字输入（含 TAPE 输入为 I 位时）及 VG/PSG 使用。 |
| DB4 | Q 区数字输出镜像，供 LAU 和 GE 类网络使用。 |
| DB5 | `0.0` 为 DET 数字输入和 LAU TEST 默认地址。GE 的 L0.0 固定取 `3.6`，类别隔离取门禁 `3.0`、风机 `3.2`、广播 `3.4`、气柜 `4.2`、阀箱/盘面 `4.4`。DET 默认隔离 A1_ISO/A2_ISO/A1_I_ISO/A2_I_ISO 依次取 `46.0/46.1/46.2/46.3`。 |
| DB201 | LAU 实际结构体及 DET、EMO 的 LAU 空接口 `DB201.SPARE`。LAU001.G 从 `DB201.DBX 32.6` 起，每台递增 18 字节，BUZZER 比同台 G 后移 12 位。 |
| DB16 | GMS/GDS 样例中登记为 VMB 的历史 DB。DET、EMO 不再将其用于 GE 空接口。 |
| DB221 | DET、EMO 的 GE 空接口固定写 `DB221.SPARE`。实际 GE 结构体 DB 仍由通讯表 D 列决定。 |

### GE 外层 FC 分配边界

| 结构体编号 | 外层 FC |
| --- | --- |
| GE0001–GE0300 | FC221 |
| GE0301–GE9000 | FC222–FC250，每 300 个占一块 |
| 风机／门禁／广播 | FC211／FC212／FC213 |

## 本地符号表示例

与上述工具直接相关的登记包括 DB3/4/5、DB12/14/16/17/30、GE 的 DB100–104、风机/门禁/广播的 DB120/121/122。GMS 的 DET 相关登记为 DB58（TAPE）、DB59（O2）、DB60–75（普通 DET），并有同号外层 FC；GDS 有 DB58、DB60 以及 DB500–576、DB578–586 的 GDS 系列登记。

以下为 ASC 中类型字段明确标记为 DB 或 FC 的全部编号。每一行独立对应一个符号表和块类型。

| 符号表 | 块 | 登记数 | 编号段 |
| --- | --- | ---: | --- |
| GMS | DB | 64 | 3–8、11–17、20–25、30、50–53、57–75、100–104、120–123、191–194、201–202、301–303、311–313 |
| GMS | FC | 106 | 1–6、9–15、30、56–75、100–113、120–121、130–132、140、150–155、160–161、170–171、190–195、200–201、204–223、240–244、249–250、260、267、279–280、292、313–314 |
| GDS | DB | 129 | 3–8、11–17、20–22、24、30、50–53、58、60、100–104、120–122、191–193、201–202、301–303、311–313、500–576、578–586 |
| GDS | FC | 154 | 1–3、5、10–12、100–108、110–113、120–121、130–132、140、150–155、160–161、170–171、190–193、200–202、206、210–219、222–223、240–244、249、260、267、279–280、292、313–314、500–542、544–576、578–586 |

来源：[GMS.ASC](../模板文件/STEP7/GMS.ASC) · [GDS.ASC](../模板文件/STEP7/GDS.ASC)

## 编号冲突检查现状 

- **DET、UDT 整块 DB 扩展**优先在本类型允许号段内接续源码最大块号，末尾容量不足时查找同类型号段内的连续空位。自动建议与手填起始号均校验源码占用、号段和连续容量。确认前请核对目标 CPU 的完整占用清单，尤其是共享预留 DB214–219。
- **DET 外层 FC**使用与结构体 DB 相同的数字。若 F 列选到其他功能已用的 FC 号，生成逻辑可以把网络写入输入源码中同号的 FC，当前没有跨工具保留号检查。
- **GE 外层 FC**使用 FC221–250。工具检查上传源码中已有的目标 FC，FC220 总控需按工程实际调用更新。每块对应 300 个 GE 结构体，与 DB 分组一致；GE9001 或 FC/DB251 以上均应被拒绝。
- **PT/HT 外层 FC**检查本次源码中的重复编号和 FC/DB 归属，以及旧 FC160 迁移时的 FC171 冲突。
- **DET_TAPE** 的新版 DB/FC 尚待工程指定。旧 DB/FC58 属于新版氧气 DET 保留号段。DET 和 EMO 的 GE 空引用均使用 DB221.SPARE。
- **DET 和 EMO 的 LAU/GE 联锁接口**目前以固定 SPARE 引用处理。通讯 C/D 列自动解析联锁属于后续规划。 [详细设计与维护契约](./STEP7块工具详细设计.md)
