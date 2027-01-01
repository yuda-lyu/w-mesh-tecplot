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
| execExportPng | fpLay, fpOut, [opt], [opt.head], [opt.fpExe], [opt.widthPic], [opt.timeoutMs], [opt.debug], [opt.funLog] | 呼叫Tecplot執行檔執行巨集(*.mcr)，將lay輸出(export)為png圖檔 |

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

//opt.fpExe defaults to 'C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe'; give it when Tecplot is installed elsewhere
//opt.timeoutMs: give up when Tecplot has not finished within this time (no limit when it is not given)
await execExportPng('./ttt.lay', './out.png', { widthPic: 1000, timeoutMs: 600000 })
```
- All input is checked before a temporary file is created and before Tecplot is started; an invalid input rejects with an `Error` that names the parameter and does not repeat the value:
  - `fpLay` must be an existing file. `fpOut` must be a file path: not an existing folder, not ending with a path separator, and not the same file as `fpLay` (`invalid fpOut: must not be the same file as fpLay`; another case of letters or a path through a linked folder is noticed too).
  - `opt.fpExe` decides which program is started, so an invalid value or a missing file is rejected (`invalid opt.fpExe: ...`) and does not fall back to the default; a link to the program may be given. When it is not given and there is no program at the default location, the message is `no Tecplot executable at the default location: give its location in opt.fpExe`. An invalid `opt.head`, `opt.widthPic` (an integer greater than 0) or `opt.timeoutMs` (an integer from 1 to 2147483647) is taken as not given; set `opt.debug` to `true` to be told about it (`opt.funLog` receives the message, `console.warn` when it is not given).
  - The path of the current working directory is written into the Tecplot macro, so it must not contain a single quote: `invalid working directory: must not contain a single quote or control characters`.
- When `opt.timeoutMs` is given and Tecplot does not finish in time (for example it waits for a license), Tecplot and the programs it started are ended, the temporary files are removed, and the call rejects with `Error('Tecplot did not finish within opt.timeoutMs')` whose `code` is `ETIMEDOUT`; an existing `fpOut` is left as it is.
- The exported png is moved to `fpOut` in two steps, so `fpOut` may be on another drive than the working directory: (1) copy it to a temporary copy `_tecplot_out_*.png` in the folder of `fpOut` (the folder is created if missing); (2) rename the temporary copy to `fpOut` inside that folder, which replaces the old file. Step (2) is tried again a few times while the old file is in use. An old file that is read-only, or that another program has open in a way that allows deleting it, is moved aside first and deleted after the new image is in place.
- If the exported png cannot be moved to `fpOut` (for example the old file is locked by another program, or `fpOut` has become a folder in the meantime) it throws an error starting with `can not move exported png to fpOut[`. The content of the old file is not lost and the temporary copy is removed. In the rare case that an old file that was moved aside cannot be moved back, its path is given in the message (`the old file is kept at [...]`). If the temporary copy cannot be removed, its path and the reason are appended to the message (`the temporary copy [...] could not be removed: ...`).
- `fpLay`, `fpOut` and `opt.fpExe` given as relative paths are resolved against the working directory at the time of the call; changing the working directory afterwards has no effect. `opt.fpExe` given as a file name only means the file in the working directory; `PATH` is not searched.
- On Windows, an `fpOut` with a name that ends with a dot or a space, with a reserved name without an extension (such as `nul`), or with a name that contains a control character or one of `<>:"|?*`, is rejected before Tecplot is started, with an error starting with `invalid fpOut: `; an existing file of such a name is left as it is.
- If Tecplot exits normally (exit code 0) but does not produce the png, it throws an error starting with `can not export fpOut[`. Tecplot batch mode writes its error reason to `batch.log` in the current working directory (on success too); when `batch.log` appears to have been written by this run (its modification time or size changed), the lines starting with `Err` are appended to the message as `, batch.log: Err: ...`. This is a heuristic: it cannot tell a write by another process apart, and a rewrite with the same modification time and size is not noticed.
- If the program exists but cannot be started (a program that does not exist is reported as above), or exits with a non-zero code, the promise rejects with the string returned by `execProcess` (`spawn[...]:` or `code[N]:` followed by the output); `batch.log` is not appended in this case.
- The temporary macro and png (`_tecplot_export_*.mcr`, `_tecplot_pic_*.png`) are created in the current working directory and removed whether the call succeeds or fails. Their names (and that of the temporary copy) contain the process number and a random code, so several calls may run at the same time in the same working directory; they still share `batch.log` (see above).
- Requirements of Tecplot 360 2013R1 (observed on the machine where this was reported, not checked by this package):
  - The x64 `tec360.exe` needs the Visual C++ 2005 SP1 MFC runtime (manifest `Microsoft.VC80.MFC` 8.0.50727.4053). When it is missing the process cannot start and the promise rejects with a string starting with `spawn[UNKNOWN]:`.
  - The environment variable `TEC_360_2013R1` must be set to the Tecplot installation folder. When it is unset, or points to a folder without the font files, no png is produced and `batch.log` contains `Err: Cannot find font input file`.

#### Example for lay:
`convertLay` puts the view of a Tecplot `.lay` file (and, for the type `'slice'`, its slices) into a built-in template and saves it as a new `.lay` file. It is not exported by the main entry, import it from `src`.
```alias
import convertLay from 'w-mesh-tecplot/src/convertLay.mjs'

//type: 'mesh', 'hole' or 'slice'
convertLay('./ttt.lay', 'abc.dat', 'mesh', './out_mesh.lay')
```
- The four parameters are checked before anything is read or written, including whether the folder of `fpOutLay` exists (`invalid fpOutLay: must be in an existing folder`); an invalid one throws an `Error` that names the parameter. On Windows, no name in the path of `fpOutLay` may end with a dot or a space, be a reserved name without an extension, or contain a control character or one of `<>:"|?*`. The data set name must not contain a quote or a control character.
- The output is written to a temporary file first and replaces `fpOutLay` as a whole, so a failed write leaves the old file as it is. `fpOutLay` may be the same file as `fpInLay`. Its folder must exist.
- The view settings of the source, and for the type `'slice'` its slice positions, must be valid numbers, and the number of intermediate slices must be an integer; otherwise an `Error` names the setting, for example `invalid SLICE1_START_X: must be a valid number`.
- For the type `'slice'`, one message on the console lists the slice settings that the source lacks (the template values are kept) and those that the template has no place for (they are not carried over).

## 用法

數字與數字字串皆以雙精度浮點數表示後寫出(有效位數超過者寫出最接近之值,如 `'9007199254740993'` 寫成 `9007199254740992`).`convertColumn` 對空陣列回空結果,而 `writeTecplot` 之 `nodes` 與 `eles` 須為非空陣列,空結果不能直接寫出,須先判斷並略過.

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
Valid input made of numbers is written byte for byte as before (the full sample mesh of 4021962 nodes and 667786 elements is checked against the Tecplot file written from it); numeric strings are now written as the double-precision numbers they denote (for example `' 12 '` as `12`). Invalid input that used to be written silently, to corrupt the file, or to fail half way is now rejected before any file is created.

Later than 1.0.110:

* `execExportPng`: the old `fpOut` is replaced by one rename instead of being deleted first, so a failure no longer loses it. The message of such a failure no longer contains `the old file has been deleted, the exported png is kept at [...]`, and the new image is not kept; the message starts with `can not move exported png to fpOut[...]: can not overwrite existing file: ` when the old file is still there. A file in use is tried again before giving up, so such a failure takes longer to be reported.
* `execExportPng`: `opt.fpExe` given as a file name only always starts the file in the working directory, the one that was checked; before, Windows could skip the working directory (when the environment variable `NoDefaultCurrentDirectoryInExePath` is set) and the call failed or started another program of that name in `PATH`.
* On Windows, `writeTecplot`, `execExportPng` and `convertLay` reject an output path when a name in it contains a control character or one of `<>:"|?*`, before anything is written and before Tecplot is started: `invalid fpOut: must not contain a name with control characters or <>:"|?*`, or `invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*` for a folder in the path (`fpOutLay` instead of `fpOut` for `convertLay`). Before, the message came from the writing of the file, for example `invalid fpNew: must be a file path`.

Later than 1.0.108:

* `writeTecplot`: the text is written in pieces of about 1 MB, and the next piece is made after the previous one has been written, so the text waiting to be written does not grow with the size of the file. The file holds the data as they were when the function was called; changing `mnes` afterwards has no effect on it.
* `writeTecplot`: a target that is a link or a folder is rejected after the input is checked and before the temporary file is opened, with the same message and `code` as before (`invalid fpNew: must be a file or not exist`; `EINVAL` for a link).
* `writeTecplot`: a target name that only the file functions reject (a lone surrogate) rejects with an `Error` that has this text as its message, no longer with the text itself.
* `convertLay`, type `'slice'`: a slice position of the source that is not a valid number, or a number of intermediate slices that is not an integer, throws `invalid SLICE1_START_X: must be a valid number` or `invalid SLICE1_NUMINTER: must be an integer` (with the name of the setting). `src/parseSliceData.mjs` does the same.
* `convertLay`: the folder of `fpOutLay` is checked before the source is read, so `invalid fpOutLay: must be in an existing folder` comes before any message about the source.
* `execExportPng`: when `opt.fpExe` is not given and there is no program at the default location, the message is `no Tecplot executable at the default location: give its location in opt.fpExe`. The message for a given `opt.fpExe` stays `invalid opt.fpExe: must be an existing file`.
* `execExportPng`: `opt.fpExe` may be a link to the program.
* `execExportPng`: the names of the temporary files keep their beginnings (`_tecplot_export_`, `_tecplot_pic_`, `_tecplot_out_`) and are followed by the process number, a dot and a random code.

Later than 1.0.107:

* The messages for an invalid input name the parameter, with its index, and no longer repeat the value. Code that compares the old text has to use the new one:

  | function | before | now |
  | --- | --- | --- |
  | `writeTecplot` | `mnes is not an effective object or array` | `invalid mnes: must be a non-empty object or array` |
  | `writeTecplot` | `invalid name` | `invalid mnes[i].name: must be a non-empty string` |
  | `writeTecplot` | `nodes is not an effective array` | `invalid mnes[i].nodes: must be a non-empty array` |
  | `writeTecplot` | `eles is not an effective array` | `invalid mnes[i].eles: must be a non-empty array` |
  | `convertLay` | `invalid type[...]` | `invalid type: must be one of 'mesh', 'hole', 'slice'` |
  | `convertLay` | `invalid PSIANGLE[...]` (any of the 19 view settings) | `invalid PSIANGLE: must be a valid number` |
  | `convertLay` | an error of Node (`ENOENT` with the path) when the source does not exist | `invalid fpInLay: must be an existing file` (no `code`) |
  | `execExportPng` | `opt.fpExe[...] does not exist` | `invalid opt.fpExe: must be an existing file` |

* `writeTecplot`: an array whose only element is invalid (`null`, `{}`) gets the message with the index, for example `invalid mnes[0].nodes[0].x: must be a valid number`, the same as an array of several elements; before, it was reported as not being an array.
* `writeTecplot`: when reading the input throws while the file is being written, the call rejects with whatever was thrown, also `null` or `undefined`, and the old file is kept; before, `null` and `undefined` were taken as success and a file with only a part of the data replaced the old one.
* `convertLay`: `fpInLay` and `fpOutLay` are checked before anything is read or written. `fpOutLay` must not be an existing folder or end with a path separator, and on Windows no name in its path may end with a dot or a space, or be a reserved name without an extension. The output replaces the old file as a whole; before, a failed write left a part of the new content. When the folder of `fpOutLay` does not exist the message is `invalid fpOutLay: must be in an existing folder` (`code` is `ENOENT` as before).
* `convertLay`: a data set name with a single quote, a double quote or a control character is rejected with `invalid fnInDat: must be a single-line string without quotes or control characters`; before, it was written and broke the line of the data set. Rename the data file.
* `convertLay`: a view setting written as `0x10`, `Infinity`, or a number too large or too small for double precision (`1e400`, `1e-400`) is rejected as not a valid number; before, it was copied into the output.
* `convertLay`, type `'slice'`: the message on the console no longer contains the path of the source, and also lists the settings of the source that the template has no place for.
* `execExportPng`: `fpLay`, `fpOut`, `opt.fpExe` and the working directory are checked before Tecplot is started (see [Example for export png](#example-for-export-png)). An `fpOut` that is a folder used to fail after the export with `can not move exported png to fpOut[...]`; an `fpOut` that ends with a path separator used to give a file of that name; an `fpOut` that is the same file as `fpLay` used to replace the lay by the png. All three are now rejected with `invalid fpOut: ...`.
* `execExportPng`: an invalid `opt.fpExe` (not a string, empty) is rejected; before, the default program was started. Leave the key out to use the default. An `opt` that is given but is not a plain object is rejected with `invalid opt: must be a readable object`.
* `execExportPng`: `opt.widthPic` must be an integer greater than 0; before, values such as `-5`, `0`, `200.5` and `'0x10'` were written into the macro. They are now taken as not given, and the width is 1000.

Up to 1.0.107:

* `writeTecplot` validates everything before opening any file, in this order: the shape of `mnes`, then the output path `fpOut`, then every mesh of an array (so when both the path and a mesh are invalid, the message of the path is given). An invalid input rejects with an `Error` whose message holds only the parameter name, the index and the kind (never the value), for example `invalid mnes[0].nodes[3].x: must be a valid number`:
  * `x`, `y`, `z` of every node must be a valid number (a number, or a decimal numeric string, which is written as the number it denotes). `null`, `NaN`, `Infinity`, non-numeric strings, booleans, objects and a missing key are rejected. Before, `null` made the field disappear from the line, so every following column of that line moved one place to the left, and a missing key was written as `0`.
  * `mat` and `type` of a node are written as `0` when missing; when given they must be valid numbers (`null`, `NaN`, `Infinity`, non-numeric strings are rejected; fractions are still accepted because they are Tecplot variables).
  * `nodes` of every element must be a plain array (a typed array such as `Int32Array` is rejected; before, it was written by chance through `join`) of exactly 8 node numbers (`ET=brick`), each an integer from 1 to the number of nodes of the same mesh. Before, a missing `nodes` was written as an empty line and a non-array or `null` element threw half way through the file.
  * `name` must not contain a double quote, a backslash or a control character (a line break included). Before, a double quote ended the zone title early so that the rest of the name was read as zone parameters, and a line break split the `ZONE` line. Such a name is rejected instead of escaped, because the escape rules of Tecplot text cannot be verified without Tecplot: this also rejects the names that were written as they were with a backslash. The error is `invalid mnes[i].name: must be a single-line string without double quotes, backslashes or control characters`.
  * `fpOut` must be a non-empty, non-blank string without a NUL character, that is not an existing folder and does not end with a path separator. On Windows, no name in its path may end with a dot or a space, or be a reserved name without an extension (see below).
* The file is replaced as a whole: it is written to a temporary file in the same folder (its name starts with the target name, cut when it is too long and left out when it contains a character that is not accepted there, and ends with `.tmp`), which replaces the target only after it has been written completely and closed. On any failure the temporary file is removed and the previous target is left as it was, so the existing output file is no longer truncated before the data is checked, no half-written file remains, and the write stream always ends. A target that is a link (symbolic link, junction) cannot be replaced and is rejected (before, the write went through the link).
* `readTecplot` (not implemented) now rejects with `Error('readTecplot is not implemented')`; before, it printed a message to the console and resolved `null`.
* The `Promise` of `writeTecplot` still resolves `undefined`. I/O failures reject with an `Error` that has a `code` (for example `ENOENT`, `EPERM`, or `EINVAL` when the target is a link); before, they rejected with the text only, which is now `err.message` with the same wording. Code that uses the rejected value as a string (`err.startsWith(...)`) has to use `err.message` or `err.code`.
* On Windows, `writeTecplot` and `execExportPng` reject an `fpOut` when a name in its path ends with a dot or a space, or is a reserved name without an extension such as `nul` or `con` (`nul.txt` is accepted), with `Error('invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space')`. The name is checked first: no temporary file is written, Tecplot is not started, and an existing file of such a name is left as it is. Before, the file was written, but most other programs could not open or delete it.
* `src/execExportPng.mjs`: the reason in the messages `can not move exported png to fpOut[...]: ...` no longer starts with `Error: ` (before: `...: Error: operation failed (code EPERM)`).
* `src/convertColumn.mjs` (not exported by the main entry): `eles` must be an array of objects whose `x`, `y`, `z`, `dx`, `dy`, `dz` are valid numbers (a missing key is no longer taken as `0`, `null` is no longer taken as `0`) and whose `mat`, `type` are valid numbers when given (missing is `0`); an invalid input throws `Error('invalid eles[i].x: must be a valid number')`. Numeric strings are converted before use: before, `x: '10'` with `dx: 1` gave the corner `xmax` as the string `'100.5'`; it now gives the number `10.5`. Valid numeric input gives the same result as before.
* `src/convertLay.mjs` (not exported by the main entry), type `'slice'`: the output now keeps the indentation, the blank lines and the CRLF line ends of the template, as the types `'mesh'` and `'hole'` always did; before, the lines were trimmed and the blank lines dropped, so only the sliced values were right and the rest of the file lost its layout. Whether Tecplot accepted the old layout-less file could not be checked here (Tecplot is not available); the new output keeps the layout of the template.
* `src/convertLay.mjs`: `fnInDat` must be a non-empty string, otherwise `Error('invalid fnInDat: must be a non-empty string')` is thrown before anything is read or written (before, `undefined` and `null` were written into the file as words). A name that contains `$&`, `$$` or similar is now written as it is; before, these were expanded and the file pointed to a wrong data set.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-mesh-tecplot/global.html).
