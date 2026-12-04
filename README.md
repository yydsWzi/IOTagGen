# IOTagGen · PLC IO 工具

IOTagGen 面向电气与自动化工程师，支持多 PLC 模块配置和 I/O 地址计算、Config 与 IO 详情表导出、旧 IO 表增量更新，以及设备点位表、IO 表和 PLC 通讯点表核对。工具也提供信号与电力拉线表、STEP7 和 InTouch 辅助功能。

- [功能与使用说明](docs/README.md)
- [下载 Windows 版](https://github.com/yydsWzi/IOTagGen/releases/latest)
- [更新日志](CHANGELOG.md)
- [版本与发布计划](docs/ReleasePlan.md)

## 本地运行

```powershell
npm.cmd ci
npm.cmd run dev
```

在 Windows 上运行 `npm.cmd run electron:build` 可生成安装版和便携版，产物位于 `dist/electron/`。
