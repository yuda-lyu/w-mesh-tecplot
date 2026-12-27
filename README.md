# w-mesh-tecplot
A tool for Tecplot data.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-mesh-tecplot.svg?style=flat)](https://npmjs.org/package/w-mesh-tecplot) 
[![license](https://img.shields.io/npm/l/w-mesh-tecplot.svg?style=flat)](https://npmjs.org/package/w-mesh-tecplot) 
[![npm download](https://img.shields.io/npm/dt/w-mesh-tecplot.svg)](https://npmjs.org/package/w-mesh-tecplot) 
[![npm download](https://img.shields.io/npm/dm/w-mesh-tecplot.svg)](https://npmjs.org/package/w-mesh-tecplot) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-mesh-tecplot.svg)](https://www.jsdelivr.com/package/npm/w-mesh-tecplot)

## 定位

將六面體網格資料輸出為Tecplot ASCII檔之工具

## 何時用 / 不適用

- 適用:把自有之六面體網格(節點座標與 8 節點元素)寫成 Tecplot 之 ASCII 檔(`ET=brick`)
- 適用:把柱狀(box)元素轉成節點與元素資料(`src/convertColumn.mjs`)
- 適用:以已安裝之 Tecplot 360 批次將 `.lay` 匯出為 png(`src/execExportPng.mjs`,Windows)
- 不適用:讀取 Tecplot 檔(`readTecplot` 尚未實作,一律 reject)
- 不適用:未安裝 Tecplot 之環境要匯出圖檔
- 不適用:VTK 格式之輸出,請用 w-mesh-vtk

## API 一覽
<!-- wpt:api:start files=WMeshTecplot.mjs,convertColumn.mjs,convertLay.mjs,execExportPng.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WMeshTecplot.readTecplot | fpDat, [name], [fpOut] | 讀取Tecplot的ASCII檔(尚待開發) |
| WMeshTecplot.writeTecplot | mnes, fpOut, [opt] | 輸出數據至Tecplot檔案 |
| convertColumn | eles | 將柱狀(box)元素陣列轉換為Tecplot brick所需之節點與元素資料 |
| convertLay | fpInLay, fnInDat, type, fpOutLay | 由來源Tecplot的lay套用內建範本，另存為展示用lay |
| execExportPng | fpLay, fpOut, [opt], [opt.head], [opt.fpExe], [opt.widthPic] | 呼叫Tecplot執行檔執行巨集(*.mcr)，將lay輸出(export)為png圖檔 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-mesh-tecplot
```

#### Example for read:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-mesh-tecplot/blob/master/g-read.mjs)]
```alias
尚待開發
```
`readTecplot` is not implemented yet: it always rejects with `Error('readTecplot is not implemented')`.

#### Example for write:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-mesh-tecplot/blob/master/g-write.mjs)]
```alias
import fs from 'fs'
import wmt from './src/WMeshTecplot.mjs'

let fpIn = './_mesh/mesh.json'
let fpOut = './_mesh/cv2tecplot.dat'
let name = 'cv2tecplot'

console.log('reading...')
let j = fs.readFileSync(fpIn, 'utf8')
let m = JSON.parse(j)
m = {
    ...m,
    name,
}
// console.log('m', m)

console.log('writing...')
wmt.writeTecplot(m, fpOut)
    .then((r) => {
        console.log('finish.')
    })
    .catch((err) => {
        console.log(err)
    })
```

#### Example for export png:
`execExportPng` runs Tecplot in batch mode to export a `.lay` file as a png. It is not exported by the main entry, import it from `src`.
```alias
import execExportPng from 'w-mesh-tecplot/src/execExportPng.mjs'

//opt.fpExe defaults to 'C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe'
await execExportPng('./ttt.lay', './out.png', { widthPic: 1000 })
```
- The exported png is moved to `fpOut` in three steps, so `fpOut` may be on another drive than the working directory: (1) copy it to a temporary copy `_tecplot_out_*.png` in the folder of `fpOut` (the folder is created if missing); (2) delete the old `fpOut` if it is a file (overwrite); (3) rename the temporary copy to `fpOut` inside that folder.
- If the exported png cannot be moved to `fpOut` it throws an error starting with `can not move exported png to fpOut[`. If step (1) or (2) fails (for example the old file is locked by another program), the old `fpOut` is left untouched and the temporary copy is removed. If step (3) fails (for example `fpOut` is a folder) the temporary copy is removed too, except when the old file has already been deleted in step (2): then the temporary copy (the new image) is kept and its path is given at the end of the message (`the exported png is kept at [...]`). If a temporary copy that should be removed cannot be removed, its path and the reason are appended to the message (`the temporary copy [...] could not be removed: ...`).
- `fpOut` (and `fpLay`) given as relative paths are resolved against the working directory at the time of the call.
- On Windows, an `fpOut` with a name that ends with a dot or a space, or with a reserved name without an extension (such as `nul`), is rejected before Tecplot is started, with an error starting with `invalid fpOut: `; an existing file of such a name is left as it is.
- If Tecplot exits normally (exit code 0) but does not produce the png, it throws an error starting with `can not export fpOut[`. Tecplot batch mode writes its error reason to `batch.log` in the current working directory (on success too); when `batch.log` appears to have been written by this run (its modification time or size changed), the lines starting with `Err` are appended to the message as `, batch.log: Err: ...`. This is a heuristic: it cannot tell a write by another process apart, and a rewrite with the same modification time and size is not noticed.
- If Tecplot cannot be started or exits with a non-zero code, the promise rejects with the string returned by `execProcess` (`spawn[...]:` or `code[N]:` followed by the output); `batch.log` is not appended in this case.
- The temporary macro and png (`_tecplot_export_*.mcr`, `_tecplot_pic_*.png`) are created in the current working directory and removed whether the call succeeds or fails. Their names (and that of the temporary copy) contain a timestamp in seconds plus a random code, so several calls may run at the same time in the same working directory; they still share `batch.log` (see above).
- Requirements of Tecplot 360 2013R1 (observed on the machine where this was reported, not checked by this package):
  - The x64 `tec360.exe` needs the Visual C++ 2005 SP1 MFC runtime (manifest `Microsoft.VC80.MFC` 8.0.50727.4053). When it is missing the process cannot start and the promise rejects with a string starting with `spawn[UNKNOWN]:`.
  - The environment variable `TEC_360_2013R1` must be set to the Tecplot installation folder. When it is unset, or points to a folder without the font files, no png is produced and `batch.log` contains `Err: Cannot find font input file`.

## 用法


寫出單一元素之網格(匯出 png 見上方 Example for export png,須安裝 Tecplot):

```js
import fs from 'fs'
import wmt from 'w-mesh-tecplot'

async function test() {

    //8個節點與1個六面體元素(節點編號由1起算)
    let nodes = [
        [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
        [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
    ].map(([x, y, z]) => ({ x, y, z, mat: 1 }))
    let eles = [{ nodes: [1, 2, 3, 4, 5, 6, 7, 8] }]

    fs.mkdirSync('./demo', { recursive: true })
    await wmt.writeTecplot({ name: 'cube', nodes, eles }, './demo/mesh.dat')
    console.log(fs.readFileSync('./demo/mesh.dat', 'utf8').split('\n').slice(0, 4).join('\n'))

}
test()
    .catch((err) => {
        console.log(err)
    })
```

## Breaking changes
Valid input made of numbers is written byte for byte as before (the full sample mesh of 4021962 nodes and 667786 elements is checked against the Tecplot file written from it); numeric strings are now written as the numbers they denote (for example `' 12 '` as `12`). Invalid input that used to be written silently, to corrupt the file, or to fail half way is now rejected before any file is created.

* `writeTecplot` validates everything before opening any file, in this order: the shape of `mnes`, then the output path `fpOut`, then every mesh of an array (so when both the path and a mesh are invalid, the message of the path is given). An invalid input rejects with an `Error` whose message holds only the parameter name, the index and the kind (never the value), for example `invalid mnes[0].nodes[3].x: must be a valid number` (the existing messages `mnes is not an effective object or array`, `invalid name`, `nodes is not an effective array` and `eles is not an effective array` are unchanged):
  * `x`, `y`, `z` of every node must be a valid number (a number, or a decimal numeric string, which is written as the number it denotes). `null`, `NaN`, `Infinity`, non-numeric strings, booleans, objects and a missing key are rejected. Before, `null` made the field disappear from the line, so every following column of that line moved one place to the left, and a missing key was written as `0`.
  * `mat` and `type` of a node are written as `0` when missing; when given they must be valid numbers (`null`, `NaN`, `Infinity`, non-numeric strings are rejected; fractions are still accepted because they are Tecplot variables).
  * `nodes` of every element must be a plain array (a typed array such as `Int32Array` is rejected; before, it was written by chance through `join`) of exactly 8 node numbers (`ET=brick`), each an integer from 1 to the number of nodes of the same mesh. Before, a missing `nodes` was written as an empty line and a non-array or `null` element threw half way through the file.
  * `name` must not contain a double quote, a backslash or a control character (a line break included). Before, a double quote ended the zone title early so that the rest of the name was read as zone parameters, and a line break split the `ZONE` line. Such a name is rejected instead of escaped, because the escape rules of Tecplot text cannot be verified without Tecplot: this also rejects the names that were written as they were with a backslash. The error is `invalid mnes[i].name: must be a single-line string without double quotes, backslashes or control characters`.
  * `fpOut` must be a non-empty, non-blank string without a NUL character, that is not an existing folder and does not end with a path separator. On Windows, no name in its path may end with a dot or a space, or be a reserved name without an extension (see below).
* The file is replaced as a whole: it is written to a temporary file in the same folder (its name starts with the target name, cut when it is too long, and ends with `.tmp`), which replaces the target only after it has been written completely and closed. On any failure the temporary file is removed and the previous target is left as it was, so the existing output file is no longer truncated before the data is checked, no half-written file remains, and the write stream always ends. A target that is a link (symbolic link, junction) cannot be replaced and is rejected (before, the write went through the link).
* `readTecplot` (not implemented) now rejects with `Error('readTecplot is not implemented')`; before, it printed a message to the console and resolved `null`.
* The `Promise` of `writeTecplot` still resolves `undefined`. I/O failures reject with an `Error` that has a `code` (for example `ENOENT`, `EPERM`, or `EINVAL` when the target is a link); before, they rejected with the text only, which is now `err.message` with the same wording. Code that uses the rejected value as a string (`err.startsWith(...)`) has to use `err.message` or `err.code`.
* On Windows, `writeTecplot` and `execExportPng` reject an `fpOut` when a name in its path ends with a dot or a space, or is a reserved name without an extension such as `nul` or `con` (`nul.txt` is accepted), with `Error('invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space')`. The name is checked first: no temporary file is written, Tecplot is not started, and an existing file of such a name is left as it is. Before, the file was written, but most other programs could not open or delete it.
* `src/execExportPng.mjs`: the reason in the messages `can not move exported png to fpOut[...]: ...` no longer starts with `Error: ` (before: `...: Error: operation failed (code EPERM)`).
* `src/convertColumn.mjs` (not exported by the main entry): `eles` must be an array of objects whose `x`, `y`, `z`, `dx`, `dy`, `dz` are valid numbers (a missing key is no longer taken as `0`, `null` is no longer taken as `0`) and whose `mat`, `type` are valid numbers when given (missing is `0`); an invalid input throws `Error('invalid eles[i].x: must be a valid number')`. Numeric strings are converted before use: before, `x: '10'` with `dx: 1` gave the corner `xmax` as the string `'100.5'`; it now gives the number `10.5`. Valid numeric input gives the same result as before.
* `src/convertLay.mjs` (not exported by the main entry), type `'slice'`: the output now keeps the indentation, the blank lines and the CRLF line ends of the template, as the types `'mesh'` and `'hole'` always did; before, the lines were trimmed and the blank lines dropped, so only the sliced values were right and the rest of the file lost its layout. Whether Tecplot accepted the old layout-less file could not be checked here (Tecplot is not available); the new output keeps the layout of the template.
* `src/convertLay.mjs`: `fnInDat` must be a non-empty string, otherwise `Error('invalid fnInDat: must be a non-empty string')` is thrown before anything is read or written (before, `undefined` and `null` were written into the file as words). A name that contains `$&`, `$$` or similar is now written as it is; before, these were expanded and the file pointed to a wrong data set.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-mesh-tecplot/global.html).
