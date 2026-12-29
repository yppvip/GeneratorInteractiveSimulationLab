# GIS Lab @VERSION@ · Windows x64 离线版

提前安装 Node.js 24.x 和 Chrome 或 Edge。完整解压后，在包含 `dist` 和 `scripts` 的 GIS Lab 目录打开 PowerShell。运行时无需安装项目依赖。

```powershell
node .\scripts\serve-static.mjs --host 127.0.0.1 --port 4173 --root dist
```

在浏览器打开 [实验室首页](http://127.0.0.1:4173/)。按 Ctrl+C 停止服务。若端口已被占用，可改用 `--port 4176` 并按终端输出访问。浏览器和端口各自保存独立记录，迁移时先导出 JSON，再到新地址导入。

从首页进入水轮、同步、异步或双机对比实验。单机实验可在「实验引导与记录」保存，再到「实验记录」导出 CSV 或 JSON。风电页提供接口说明，运行算例待另行立项。

## 文件校验

在 GIS Lab 目录执行以下命令。校验成功时输出文件数，缺失或内容不符时停止。

```powershell
$rows = Get-Content -LiteralPath .\SHA256SUMS.txt
foreach ($row in $rows) {
    $hash, $path = $row -split '  ', 2
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256 -ErrorAction Stop).Hash -ne $hash) {
        throw "校验失败 $path"
    }
}
"已核验 $($rows.Count) 个文件"
```
