# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

## writeTecplot、readTecplot、convertColumn、convertLay 之輸入檢測與寫出安全(第 916 項,2026-12-06)

需求出處:主控每日 wsemi 下游盤查(12-05 批)之缺陷 M4 與附帶發現:`convertColumn` 數字字串相接、`writeTecplot` 先開檔才驗資料(throw 時既有輸出檔已截斷、串流不結束)、節點 `null` 使欄位錯位、`name` 含引號破壞 ZONE 列、`readTecplot` 空殼 resolve `null`、slice 範本經 `sep` 失去縮排與空行。同族 w-mesh-vtk 1.0.76 之作法(無效值於開檔前帶索引 reject、暫存檔再改名)為參照。依 dspec〈輸入參數之檢測機制〉K2、K4、K8、K9、V17、V19、V20。

### R-WT-01 檢測先於任何副作用:全部通過才開檔

- 規則:`writeTecplot` 依序檢測 `mnes`(既有訊息)、`fpOut`、各 mne(`chkMne`:name→nodes→eles→節點內容→元素內容),**全部**通過後才建立暫存檔;任一無效即 `throw Error`(async 函數即 reject),不建立任何寫入串流、不動既有輸出檔、資料夾內不多出任何檔。訊息只帶參數名、索引與種類,不回顯輸入值(K9);三則既有訊息 `mnes is not an effective object or array`、`nodes is not an effective array`、`eles is not an effective array` 與 `invalid name` 維持原文(此四則不帶索引、不符 V19 `invalid <name>: must be <kind>` 格式,係為保持既有訊息而不改;是否改為 V19 形式待主控裁示,見 state.md〈四〉)。多筆時第 i 個 mne 無效,前面各 mne 不得已寫出;兩者(fpOut 與 mne)皆無效時回 fpOut 之訊息。每個 mne 之 `name`、`nodes`、`eles` 只讀取一次(K4:`chkMne` 回傳檢測過之值,寫出階段重用同一份,不再讀)。
- 盤點:`rg -n "chkMne|chkPath|bdw.create|new Error" src/WMeshTecplot.mjs`;判準:`bdw.create(` 只出現 1 處且位於所有 `chkMne`、`chkPath` 呼叫之後。
- 站點全集:`bdw.create` 1 處(已套 1/1,位於檢測之後);`throw new Error` 於 `chkMne` 內 8 處(name 2、nodes 1、eles 1、x/y/z 1、mat/type 1、ele.nodes 陣列 1、ele.nodes 編號 1,各 1 站)與 `writeTecplot` 內 4 處(mnes、fpOut 訊息、fpOut 資料夾、fpOut 之 Windows 名稱),皆於開檔前。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈invalid …〉各群之 `wantReject`(斷言 reject 為 Error 且訊息全文、`fs.createWriteStream` 呼叫 0 次、既有檔內容不變、資料夾無他檔);〈fpOut〉之檢測順序案(fpOut 與 mne 皆無效回 fpOut 訊息);〈writing is all-or-nothing〉之「只讀一次」案(以 getter 計 name、nodes、eles 各被讀 1 次且輸出等於預期)。

### R-WT-02 node 之 x、y、z 必為有效數字;mat、type 缺漏為 0、有給須為有效數字(K4、K8)

- 規則:`isenum`(`wsemi`)判定;缺漏(`undefined`,含明確給 `undefined`)、`null`、`NaN`、`±Infinity`、非數字字串(`'abc'`、`''`、`'-'`、`'NP'`、`'0x10'`、`'1e400'`、`'Infinity'`、`'true'`)、布林、物件、陣列、BigInt、包裝物件一律無效;**不以 0 取代**(K8)。有效之數字字串以 `Number()` 轉為數字再寫出(K4,`' 12 '` 寫 `12`)。`mat`、`type` 缺漏(`undefined`)寫 `0`,有給(含 `null`)須為有效數字,**不限整數**(Tecplot 變數為浮點,既有輸出可含小數,與 w-mesh-vtk 之「整數」不同)。node 非物件(`null`、數字、字串、陣列)以 x 無效報告。訊息 `invalid mnes[i].nodes[j].<k>: must be a valid number`。
- 殘餘:節點之 5 個欄位於檢測與寫出各讀一次(不快照 400 萬節點),只有存取器(getter)可使兩次不同;各 mne 之 `name`、`nodes`、`eles` 已只讀一次(R-WT-01)。
- 盤點:`rg -n "isenum|Number\(get" src/WMeshTecplot.mjs`
- 站點全集:檢測 2 處(x/y/z 迴圈、mat/type 迴圈)、寫出轉換 5 處(`Number(get(node, …))`)——已套 5/5;寫出與檢測之欄位集合相同(x、y、z、mat、type)。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈invalid node values〉:x、y、z 各 21 種無效值(`BAD_NUMS`)＋缺漏＋明確 `undefined`,mat、type 各 21 種,非物件 node 5 種,多筆索引;數字字串轉換一案(含 `' 12 '`、`'1e3'`、`'010'`、`'+7'`、`'.5'`、`'5.'`)。

### R-WT-03 ele 之 nodes 必為 8 個 1~節點數之整數編號(`ET=brick`)

- 規則:`get(ele, 'nodes')` 須為一般陣列(`isarr`,只收 `[object Array]`;型別化陣列如 `Int32Array` 拒收——舊版以 `join` 偶然可寫出,README〈Breaking changes〉已載)且恰 8 個(`NODES_PER_ELE`),每個以 `iseint(v, { min: 1, max: nd })` 判定(`nd` 為**同一 mne** 之節點數;整數字串亦可,寫出轉為數字)。ele 非物件或缺 `nodes` 以陣列無效報告。訊息 `invalid mnes[i].eles[j].nodes: must be an array of 8 node numbers`、`invalid mnes[i].eles[j].nodes[k]: must be a node number (an integer from 1 to the number of nodes)`。同一 ele 內重複編號(退化六面體)不拒收(屬網格品質)。
- 盤點:`rg -n "NODES_PER_ELE|iseint|map\(get\(ele" src/WMeshTecplot.mjs`
- 站點全集:檢測 2 處(陣列、編號)、寫出轉換 1 處——已套 3/3。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈invalid element nodes〉5 案(缺漏／非陣列／個數不符、ele 非物件、8 個位置逐一 × 12 種無效值、邊界 1 與節點數、節點數取同一 mne 者)。

### R-WT-04 name 不得含會破壞 ZONE 列之字元:拒收,不跳脫

- 規則:`name` 須為有效字串(`isestr`,否則 `invalid name`),且不得含雙引號 `"`、反斜線 `\`、控制字元(`\x00-\x1f`、`\x7f`,含 CR、LF、Tab),否則 `invalid mnes[i].name: must be a single-line string without double quotes, backslashes or control characters`。空白、逗號、單引號、非 ASCII 照常寫出。
- 依據(拒收而非跳脫):`ZONE T="<name>"` 以雙引號括住標題,`"` 會提早結束標題而使其後文字成為 ZONE 參數(標題注入),換行會拆行;Tecplot 文字以反斜線為跳脫字元(`\"`、`\\`)之規則來自記憶,**本機無 Tecplot 且不連網,無法驗證**,錯誤之跳脫會寫出與使用者所給不同之標題,故拒收為唯一不依賴未驗證知識之作法。反斜線一併拒收(結尾之反斜線會跳脫收尾引號),代價為「本就含反斜線之名稱」由照寫改為拒收(README〈Breaking changes〉已寫;是否放寬為只拒結尾反斜線待主控裁示,見 state.md〈四〉)。
- 盤點:`rg -n "RE_BAD_NAME" src/WMeshTecplot.mjs`;站點:定義 1、使用 1。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈name〉13 種(含標題注入、CR、LF、CRLF、Tab、NUL、0x1f、DEL、結尾反斜線)＋多筆索引;合法名稱(空白、逗號、單引號、中文、斜線)原樣寫出一案。

### R-WT-05 fpOut

- 規則:`chkPath(fpOut, 'fpOut', { nonBlank: true })`(非字串、空字串、純空白、含 NUL 皆無效,訊息為 wsemi 之 V19 原文);再拒收以 `/` 或 `\` 結尾者與既存資料夾(`invalid fpOut: must be a file path`)。受保護路徑全集(磁碟根、UNC 分享根、裝置路徑)屬 wsemi 內部判定,由 `fsBuildWriteStreamText` 與 `fsRenameFileSafe` 拒收(以 reject 字串回報),本套件不自寫。Windows 上路徑任一段名稱以點或半形空白結尾、或為不帶副檔名之保留名(`nul`、`con` 等)者見 R-WT-09。
- 盤點:`rg -n "chkPath|fsIsFolder" src/WMeshTecplot.mjs`;站點 2。狀態:已套。
- 測試:`test/write.test.mjs`〈fpOut〉5 案(7 種無效值、5 種資料夾與尾分隔形、檢測順序,及 R-WT-09 之 2 案)。

### R-WT-09 輸出檔名不為 Windows 所接受者,先於任何副作用拒絕

- 規則:`src/chkOutName.mjs` 之 `chkOutName(絕對路徑)` 回傳說明字串(`invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space`)或空字串;`writeTecplot` 於 `fpOut` 檢測內(各 mne 之前、暫存檔之前)、`execExportPng` 於執行 Tecplot 之前呼叫,非空即 `throw new Error`。既存之此類舊檔(舊版寫出)不得被刪除或改動。非 Windows 不拒任何名稱。
- 判準須與實際取代輸出檔之 wsemi 寫檔函數(1.9.128 起)相同,不得多拒寫得出之名稱(`nul.txt`、`con.dat`):`isFileName` 之 `win32Strict` 另拒此類,不可用;亦不自寫名稱清單。wsemi 未公開該判定,故以同一判定之 `fsRenameFileCore` 給「任何查詢皆不存在」之替代 `fs` 取得其依字面之拒收訊息,不碰磁碟(`fsRenameFile` 之 `fs` 固定為 Node 內建,給了替代者亦不用);wsemi 若公開該判定即改用(回饋 #8)。
- 盤點:`rg -n "chkOutName\(" src` 應 3 處(定義 1、呼叫 2);呼叫站點為 `WMeshTecplot.mjs`、`execExportPng.mjs` 各 1,已套 2/2。
- 測試:`test/write.test.mjs`〈fpOut〉之「on Windows, a name in the path …」(6 種名稱、舊檔不變、未開任何串流、先於各 mne)與「a name is rejected only when the file functions of wsemi reject it …」(11 種名稱與 `fsWriteText` 逐一對照);`test/api-execExportPng.test.mjs` 之「Windows上fpOut之任一層名稱…」(Tecplot 未執行、舊檔不動)與「保留名帶副檔名(nul.png)…」。

### R-WT-06 整檔取代:暫存檔 → 關閉 → 改名;失敗不截斷既有檔、不留半檔、串流必結束

- 規則:寫入與輸出檔同資料夾(同磁碟)之暫存檔,檔名由 wsemi `genTmpFilePath('tmp', { fd, prefix: '<輸出檔名>.' })` 產生(前綴超過 150 個 UTF-8 位元組即截短,故輸出檔名達 255 字元亦寫得出;2026-12-24 前為「輸出檔名＋隨機碼」相接,219 字元起即開檔失敗),`bdw.end()` 之 Promise 與 `pm` 皆等完成(串流已 close)後才 `fsRenameFileSafe(tmp, 目標, { overwrite: true })`;寫入或改名失敗即 `fsDeleteFileSafe(tmp)` 後重拋(寫入失敗拋 `pm` 之 reject 值,改名失敗拋其 `error`;wsemi 1.9.128 起兩者除引數無效外皆為 Error,系統錯誤與狀態不合者帶 `code`,訊息不變,不帶輸入值),目標維持原狀。寫入階段(表頭與各 ZONE 之 `bdw.write`)以 try/catch 包住:同步例外(如串流已銷毀、存取子拋錯)亦先 `bdw.end()`、等 `pm` 與 `pmEnd`、刪暫存檔,再重拋;同步例外與 `pm` 之 reject 並存時優先拋同步例外。暫存與取代用**同一解析後路徑**(`..`)。目標為連結(符號連結、junction)時 `fsRenameFileSafe` 拒收,故 reject(舊版穿過連結寫入)。多個 mne 寫入同一檔之各個 ZONE,故只有一個暫存檔。成功值為 `undefined`(同舊版)。
- 殘餘:暫存檔刪除失敗(占用)時殘留不另報;同一目標之並行寫入未處理(後完成者取代先完成者,與舊版「互相截斷」相比無半檔);串流寫入未做背壓(`fsBuildWriteStreamText` 之既有行為;全樣本寫出時行程 RSS 約 1.5 GB,但該量含已解析之網格〔堆積約 1 GB〕,未單獨量測寫出本身之增量,故不能據此斷言背壓之成本)。
- 盤點:`rg -n "fpTmp|fsRenameFileSafe|fsDeleteFileSafe|await pm" src/WMeshTecplot.mjs`
- 站點全集:暫存路徑 1、串流建立 1、等待 `pm`/`pmEnd` 2、失敗刪除 2、改名 1——已套。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈writing is all-or-nothing〉11 案(長檔名〔219、255 字元、中文 253 位元組〕寫得出且暫存檔名不超過 255 位元組、第 2 個 zone 無效不截斷、無串流殘留〔斷言 `createWriteStream` 0 次〕、寫入階段同步拋錯〔串流已結束、暫存檔已刪、舊檔不變〕、只讀一次、成功只留目標、獨占鎖目標〔僅 Windows;探測只改名一次,未被擋則改回並略過〕、close 先於 rename、junction、串流中途注入失敗〔斷言 reject 原因〕、失敗〔驗證失敗與 I/O 失敗各一〕後可再寫同目標且位元組等於預期)。

### R-WT-07 readTecplot 空殼:明確 reject

- 規則:`readTecplot` 一律 `reject Error('readTecplot is not implemented')`,不讀檔、不 `console.log`、不建立輸出檔、不以 `resolve(null)` 假裝成功(與 `readVtk` 一致)。公開函數仍匯出(簽章不變)。
- 盤點:`rg -n "not implemented|console.log" src/WMeshTecplot.mjs`;狀態:已套。
- 測試:`test/read.test.mjs` 3 案(各種引數皆 reject 同訊息、不輸出 console 且不建檔、匯出鍵不變)。

### R-WT-08 合法輸入之輸出逐位不變

- 規則:有效數字之輸入(含負數、小數、指數、`-0`、字面數字字串 `'10'`)寫出之位元組與舊版相同;`mat`、`type` 缺漏寫 `0`;node、ele 之多餘鍵忽略;多筆為同檔之多個 ZONE。**唯一有意之差異**:非規範形式之數字字串改以其數值寫出(`' 12 '`→`12`、`'1e3'`→`1000`)。
- 證據:全樣本(`_mesh/mesh.json` 4021962 節點、667786 元素,411 MB)經 `writeTecplot` 之輸出與 `_mesh/cv2tecplot.dat`(140240246 位元組)逐位相同(舊版與新版各驗一次);小樣本 22 案(真實樣本最小子集,預期行取自該 `.dat` 之對應行)新舊版皆綠;L3 對拍 400 筆隨機合法輸入整個輸出樹雜湊相同。
- 測試:`test/api-fullSample.test.mjs`(無 `_mesh` 時略過)、`test/write.test.mjs`〈valid input〉。

### R-COL-01 convertColumn 之輸入檢測(K4、K8)

- 規則:`eles` 須為陣列(`Array.isArray`;空陣列回空 nodes 與空 eles);各元素須為物件;`x、y、z、dx、dy、dz` 以 `isenum` 判定並 `Number()` 轉換後才運算(舊版 `xc + dx / 2` 對字串為相接,`x:'10'` 得 `'100.5'`),缺漏、`null` 皆無效(舊版以 0 取代);`mat、type` 缺漏為 0、有給須為有效數字。同步函數,無效 `throw Error`(`invalid eles: must be an array`、`invalid eles[i]: must be an object`、`invalid eles[i].<k>: must be a valid number`)。
- 盤點:`rg -n "getNum\(|isenum" src/convertColumn.mjs`;站點:`getNum` 8 處(6 必給、2 預設 0),已套 8/8。狀態:已套。
- 測試:`test/unit-convertColumn.test.mjs`(合法 4 案、數字字串 2 案、無效 11 案)。

### R-LAY-01 convertLay slice 型保留範本之縮排、空行與換行

- 規則:slice 型逐行處理範本用 `split(c, '\n')`(wsemi),**不用 `sep`**(`sep` 會 trim 各行並剔除空行,輸出失去縮排、空行且 CRLF 變 LF,與 `:64` 註解「保留範本縮排與換行」相反);以 `/=[^\r\n]*/` 只換等號後之值,`join('\n')` 原樣接回。mesh、hole 型不經此段,本就逐位保留。`parseSliceData`、`parseViewData` 解析**來源 lay** 仍用 `sep`(逐行 trim 供鍵值比對,不寫出)。
- 盤點:`rg -n "sep\(|split\(" src/convertLay.mjs src/parseSliceData.mjs src/parseViewData.mjs`;`convertLay.mjs` 內 `sep` 0 處、`split` 1 處。
- 未驗證:Tecplot 是否接受舊版失去縮排之 slice lay(盤查 U3,本機無 Tecplot);新版輸出之版面與範本一致。
- 已知落差(未改,不在本輪範圍):`type` 無效時之訊息 `invalid type[<值>]` 回顯輸入值(K9),為既有訊息;測試只斷言以 `invalid type` 起首,不釘住回顯格式,日後改為 `invalid type: must be one of …` 時測試不必改。替換一律以**函數**給值(`replaceAll(k, () => v)`、`replace(re, () => …)`),值內之 `$&`、`$$`、`$'` 等照原樣寫出;`fnInDat` 須為非空字串,否則先於讀寫拋 `invalid fnInDat: must be a non-empty string`(MT5,2026-12-24)。
- 狀態:已套。
- 測試:`test/unit-convertLay.test.mjs`(輸出等於來源 lay〔範本填入 19 鍵與 fn、改切片數值〕逐位相同、改動行保留縮排與 CRLF、來源無切片區段時範本預設原樣並提醒、mesh/hole 逐位、未知 type、`fnInDat` 含替換樣式者逐字寫出〔三種 type 各 7 值〕與無效值)。

### 盤查報告 w-mesh-tecplot 站(MT1~MT11)之處置

- MT6 = M4① → R-COL-01;M4② → R-WT-01、R-WT-06;M4③ → R-LAY-01;§2 三點 → R-WT-02、R-WT-04、R-WT-07。
- **本輪未處理(不在任務書範圍)**:MT1(`parseViewData` 之 `isnum`→`isenum`)、MT2~MT4(`execExportPng` 之 `widthPic`、`head`、`fpExe`、`fpLay` 入口)、MT7(低,`execExportPng` 之 `split`＋`trim`)。MT8~MT11 盤查已判保留(D 類,R-EXPNG-01)。

## execExportPng(Gitea #148)

需求出處:使用端於重產展示圖時發現(Gitea #148)。覆寫為使用者裁定(重產至同名 png 為常見用法),不採「已存在即拋錯」。wsemi 之 `fsRenameFile` 於目的檔已存在時回 error 而不改名,屬 wsemi 設計,不改、不繞。

### R-EXPNG-01 fpOut 為檔案時覆寫,移檔分三步、結果必檢查(主控裁定,2026-11-15)

- 規則:產出之 png(位於 cwd)移至 fpOut 時,因 wsemi `fsRenameFile` 以 `fs.renameSync` 改名(Windows 跨磁碟必失敗)且目的檔已存在時回 error 不改名,分三步,每步回傳之 `error` 皆須檢查:
  1. 以 wsemi `fsCopyFile` 複製到 fpOut 同資料夾之暫存複本 `_tecplot_out_<id>.png`(上層資料夾不存在時由 `fsCopyFile` 建立,維持「上層資料夾自動建立」);失敗即 throw、清除可能之殘檔,舊 fpOut 不動。
  2. fpOut 為檔案則 `fsDeleteFile`(覆寫);失敗即 throw、清除暫存複本,舊 fpOut 不動。
  3. 同資料夾內 `fsRenameFile` 暫存複本 → fpOut;失敗即 throw:**舊檔已於步驟 2 刪除者保留暫存複本(新圖)並把其路徑寫入訊息(`the exported png is kept at [<路徑>]`,置於訊息末)**;舊檔未被刪者(fpOut 不存在、為資料夾等)清除暫存複本。
  步驟 2 之「fpOut 是否為檔案」以 `isFileSafe` 判斷:判斷所用之狀態查詢拋錯(例如他行程於前後兩次查詢之間移走檔案、或 `lstat` 回報不存在以外之錯誤而 `stat` 可取得)時視為非檔案,不外拋(否則錯誤無前綴且暫存複本殘留)。wsemi `fsIsFile` 之內部實作隨版本而異(1.9.85 先 `stat` 再 `lstat`;1.9.86 起依 R-FS-ENTRY-01 只以 `lstat` 判定,ENOENT 回 false 不拋),**本規則之保證不依賴它用哪種查詢、查幾次**:他行程於步驟 2 之判斷前後移走或換掉 fpOut,結果必為新圖就位,或以搬移前綴 throw 且暫存複本不殘留(舊檔已於步驟 2 刪除而步驟 3 失敗者,依上列保留暫存複本),不得外洩無前綴之原始錯誤。暫存複本應清除而清除失敗(`rmCopy` 取得 `fsDeleteFile` 之 error)時,於訊息末寫明 `; the temporary copy [<路徑>] could not be removed: <原因>`。各步與清除之 `<原因>` 一律以 wsemi `getErrorMessage(error)` 取文字(wsemi 以字串或 Error 回報),不直接相接(會多出 `Error: `);盤點:`rg -n "\.error\}" src/execExportPng.mjs` 須 0 筆,`rg -c "getErrorMessage\(" src/execExportPng.mjs` 為 5 處。
  所有分支之訊息皆以 `can not move exported png to fpOut[` 開頭。Tecplot 巨集內之匯出路徑維持 cwd 下之暫存 png(fpOut 資料夾可能含非 ASCII 字元,Tecplot 2013 之處理本機無法驗證,不改)。暫存複本之名與 cwd 暫存 png(`_tecplot_pic_`)不同前綴,使 fpOut 位於 cwd 時兩者不相撞。
- 路徑:`fpLay` 與 `fpOut` 於第一次 `await` 前即以 `path.resolve` 固定為絕對路徑(`fpOutAbs`;訊息仍顯示呼叫端給定之字串),`await` 期間 cwd 被改動不得使覆寫(含刪舊檔)落在別的資料夾;`fpOut` 非字串者不 resolve,`moveToOut` 回 `…: fpOut must be a non-empty string` 而 throw。
- 盤點:`rg -n "fsCopyFile\(|fsRenameFile\(|fsDeleteFile\(|path.resolve\(" src/execExportPng.mjs`
- 站點全集:`src/execExportPng.mjs` 之 `moveToOut`:複製 1 處、刪舊檔 1 處、改名 1 處(皆用 `fpOutAbs`)——已套 3/3;`moveToOut` 內另有 3 處 `fsDeleteFile(fpCopy)` 為暫存複本之清除(步驟 1 失敗、步驟 2 失敗、步驟 3 失敗且舊檔未刪);`execExportPng` 之 `finally` 內 2 處為 cwd 暫存之清除(見 R-EXPNG-03)。
- 狀態:已套。
- 未涵蓋(依 wsemi 原始碼推演,未測;本機無建立符號連結之權限,實測 `symlink` 回 EPERM):`fpOut` 為符號連結——指向既有檔者 `fsIsFile` 判為非檔案,步驟 3 因目的已存在而 throw(不覆寫連結目標);懸空連結於 wsemi 1.9.85 由底層 rename 取代連結本身,**1.9.86 起 `fsRenameFile` 之目的存在判定改以 `lstat`(R-FS-ENTRY-01:連結本身即為項目),懸空連結亦視為已存在,步驟 3 throw(連結不動、暫存複本清除)**;FIFO/socket 等特殊檔被 `fsIsFile` 判為檔案而會被覆寫(Windows 上無此類檔,不處理)。真實跨磁碟(本 VM 僅單一磁碟)以模擬 `renameSync` 僅同資料夾可用(EXDEV)驗證。
- 測試(`test/api-execExportPng.test.mjs`):「fpOut不存在時產出png(行為不變)」「fpOut已存在時覆寫為新產出之png(同寬但lay內容改變)」「…(不同寬)」「fpLay與fpOut為相對路徑時…cwd改變不影響覆寫之目的檔」「產出之png無法移至fpOut時throw並清暫存(fpOut為資料夾)」「舊fpOut被其他程式鎖住無法覆寫時throw並清暫存且舊檔內容不變」(步驟 2,真實鎖檔)「步驟1複製失敗(含複製到一半留下殘檔)時throw…」「fpOut之上層路徑為檔案而無法複製時throw」「Windows上fpOut之任一層名稱以點或空白結尾、或為保留名時, 於執行Tecplot與刪除舊檔之前throw…」「保留名帶副檔名(nul.png)之fpOut照常產出」(R-WT-09)「步驟3改名失敗而舊檔已刪時,保留暫存複本…」「步驟3改名失敗而無舊檔被刪時…不保留暫存複本」「步驟2判斷fpOut是否為檔案之狀態查詢後, fpOut被他行程移走(真實移除)…」「步驟2判斷fpOut為檔案後、刪除前舊檔被他行程移走(真實移除)…」「步驟1複製後、步驟2判斷前fpOut被他行程換成資料夾(真實操作)…」「步驟2判斷fpOut是否為檔案時狀態查詢拋ENOENT以外之錯誤(lstat回EPERM而stat可取得)…」(以上 4 案取代原「lstat拋ENOENT」謊報案,見 R-EXPNG-05 競爭之模擬)「暫存複本無法清除時, 訊息寫明其路徑與原因」「fpOut與cwd不同磁碟時(模擬renameSync僅同資料夾可用)仍可覆寫fpOut」;真機同名 2 案。

### R-EXPNG-02 失敗訊息之前綴契約

- 規則:Tecplot 未產出 png → `Error`,訊息以 `can not export fpOut[<fpOut>]` 開頭(此前綴為既有契約,不得改);產出之 png 無法移入 → `Error`,訊息以 `can not move exported png to fpOut[` 開頭;Tecplot 啟動失敗或離開碼非 0 → 原樣 reject `execProcess` 回傳之字串(`spawn[...]:`、`code[N]:`),不包成 Error。
- 盤點:`rg -n "can not export|can not move|throw " src/execExportPng.mjs`
- 狀態:已套。
- 測試:同檔「Tecplot未產出png…」4 案與「Tecplot離開碼非0時…」(斷言完整字串 `code[1]:\nfake tecplot failed\r\n`)。

### R-EXPNG-03 暫存巨集與暫存 png 於所有離開路徑清除

- 規則:`_tecplot_export_*.mcr` 與 `_tecplot_pic_*.png`(皆於 cwd)於成功、未產出、無法移入、`execProcess` reject、巨集寫入失敗皆須清除;巨集之寫入與清除皆在同一 `try/finally` 內。同資料夾暫存複本 `_tecplot_out_*.png` 之清除見 R-EXPNG-01(唯一保留者:步驟 3 失敗而舊檔已刪,其路徑在錯誤訊息中)。清除為盡力而為(`fsDeleteFile` 之 error 不外拋,被鎖住時殘留,與修前相同)。
- 盤點:`rg -n "fpTempPng|fpTempMcr" src/execExportPng.mjs`;判準:`writeFileSync(fpTempMcr` 位於 `try` 內,`fsDeleteFile(fpTempPng)`、`fsDeleteFile(fpTempMcr)` 位於 `finally` 內。
- 狀態:已套(修前 `execProcess` reject 時巨集殘留)。
- 測試:同檔各案之 `listTemp` 斷言;「Tecplot離開碼非0時…」為修前紅。巨集部分寫入失敗之路徑未測(無法穩定製造)。

### R-EXPNG-04 失敗訊息附 batch.log 之 Err 行

- 規則:未產出 png 時,若本次執行有寫 cwd 之 `batch.log`,訊息尾附 `, batch.log: ` 與該檔以 `Err` 開頭之行(去前後空白,以 ` | ` 串接);「本次有寫」判準為執行前後 `mtimeMs` 或 `size` 任一不同(或執行前不存在而現存在);本次未寫則不附(舊內容之錯誤不得附入)。`batch.log` 路徑於呼叫初始以 `path.resolve('./batch.log')` 定下,不隨 await 期間 cwd 變動。
- 殘餘:同毫秒且同大小之覆寫漏附(只影響訊息);若 Tecplot 以附加方式寫入,舊 `Err` 行會一併附入(未驗證)。
- 盤點:`rg -n "batch.log|statFile|getErrOfBatchLog" src/execExportPng.mjs`
- 狀態:已套。
- 測試:同檔「…本次有寫batch.log時訊息附Err開頭之行」「batch.log於執行前已存在且本次內容被覆寫時…」「batch.log被覆寫但修改時間未變(僅大小改變)時…」(替身 `logsamemtime` 模式,隔離 size 比較)「…本次未寫batch.log時,不附舊batch.log之Err行」「…無batch.log時…」;真機第 3 案。

### R-EXPNG-05 測試不下載執行檔;無 Tecplot 時以本機替身實跑

- 規則:本庫測試不下載任何執行檔;替身找得到 csc.exe 而編譯失敗時須 throw(測試轉紅),不得當成略過;替身檢核引數為 `-b <絕對路徑且存在之lay> -p <mcr>`(傳相對路徑或漏旗標時離開碼 3)。`execExportPng` 以 `spawn`(不經 shell)啟動 `fpExe -b <lay> -p <mcr>`,Windows 上 node 無法當替身(`node -b` 回 bad option),`.cmd/.bat` 在 spawn 不經 shell 時 node 拒絕(EINVAL);故以本機 .NET Framework 之 `csc.exe` 編譯一支小替身(`test/tools/fakeTecplot.mjs`),依環境變數 `FAKE_TEC_MODE` 模擬 Tecplot 批次模式之可觀察行為。非 Windows 或無 csc 時該組略過。真機案以 `W_MESH_TECPLOT_EXE` 或預設安裝路徑判斷是否略過。
- 測試之臨時檔放 `test/_tmp/api-execExportPng/`,`after` 清除(上層 `test/_tmp` 為空時一併移除)。
- 無法以真實環境穩定製造之系統呼叫失敗(複製失敗、複製到一半留殘檔、步驟 3 改名失敗、跨磁碟 EXDEV),以「Node fs 層之故障注入」製造:測試暫時改寫 `fs.copyFileSync`/`fs.renameSync`(wsemi 與本函數皆以同一 `fs` 物件於呼叫時取用),只讓符合條件(檔名前綴 `_tecplot_out_`、或新舊路徑不同資料夾)之呼叫失敗,其餘委派原函數,`finally` 還原;`execExportPng`、`moveToOut`、wsemi 皆走真實路徑,不替身任何套件內部接縫。注入函數記錄 `hits`(被注入失敗之呼叫引數)與 `calls`(該方法全部呼叫),每案須斷言注入確實命中(及命中之來源/目的),避免注入未生效而斷言仍因他故成立(外審 #7)。
- **模擬「他行程競爭」不以替身謊報狀態查詢**(2026-11-29,wsemi 1.9.86 連動後原「令 `fs.lstatSync(fpOut)` 拋 ENOENT」案轉紅):謊報之 ENOENT 同時騙過步驟 3 改名前之「目的是否存在」檢查,而 `fsIsFile` 與 `fsRenameFile` 各用 `stat` 或 `lstat` 隨 wsemi 版本而異,測試因此耦合於 wsemi 之內部呼叫順序。改以測試內之 `raceFs`(於指定 fs 呼叫之前或後執行一次**真實**檔案操作〔移除、換成資料夾〕,不改變任何呼叫之結果;觸發點同列 `statSync` 與 `lstatSync`)製造競爭,並以 `state.fired` 斷言競爭確實發生;「判斷本身失敗」以 `injectFs` 令 `lstatSync` 回 EPERM(非「不存在」,`stat` 可取得)製造,斷言只取各版皆成立之契約(不外洩原始錯誤、不殘留暫存複本、舊檔不動或新圖就位)。驗證:對 wsemi 1.9.85(`npm pack` 解於 `./tmp` 鏡像根,依賴由上層解析)與 1.9.86 皆綠;變異(`isFileSafe` 去 try/catch〔1.9.85 轉紅 2 案、1.9.86 僅 EPERM 案紅,因 1.9.86 之 `fsIsFile` 對 ENOENT 不拋〕、`isFileSafe` 改為舊 `fsIsFile` 之形狀〔`stat` 拋則 false,再 `lstat` 且不攔錯〕、步驟 3 失敗不清暫存複本、刪舊檔改裸 `unlinkSync`)於兩版皆使至少 1 案轉紅。
- 狀態:已套。

### R-EXPNG-06 `batch.log` 位置(主控裁定維持現況,2026-11-15)

- 現況:Tecplot 批次模式把 `batch.log` 寫於 spawn 時之 cwd(即呼叫端 cwd);成功時亦寫,故呼叫端於專案根目錄執行即在根目錄留下此檔。
- 裁定:維持現況(README 已註明),不改。可行改法與代價見 `sgud/exp/experience.md`〈batch.log 位置之分析〉;方案 A(私有工作夾)須先於有 Tecplot 之機器驗證 lay 內相對資料路徑不受 cwd 影響才可實作。
- 狀態:不做(維持現況)。

### R-EXPNG-07 暫存名唯一(主控裁定,2026-11-15)

- 規則:暫存巨集 `_tecplot_export_<id>.mcr`、cwd 暫存 png `_tecplot_pic_<id>.png`、同資料夾暫存複本 `_tecplot_out_<id>.png` 之 `<id>` 為 `now2strp()`(秒級時間戳)加 `_` 與 wsemi `genID(8)`(62 字元集 8 碼,同一秒內碰撞機率約 1/62^8)。同一行程與跨行程(同 cwd)同時呼叫皆不相撞。`batch.log` 於並發時仍共用,「本次是否寫入」之啟發式(R-EXPNG-04)維持,README 已註明。
- 盤點:`rg -n "now2strp\(\)|genID\(" src/execExportPng.mjs`;站點全集:1 處(`id`),已套 1/1;`rg -n "_tecplot_(pic|export|out)_" src/execExportPng.mjs` 之 3 處皆以 `${id}` 組成。
- 狀態:已套。跨行程以隨機碼保證(與行程無關),未另起行程測;同一行程並發以測試證明。
- 殘餘:唯一性為機率保證(隨機碼為 `Math.random`、無排他建立與撞名重試;Windows 檔名大小寫不敏感時同秒兩次碰撞率約 6×10⁻¹³);`fpOut` 恰等於本次暫存路徑(須預測隨機碼)不處理。
- 測試:「同一cwd同時執行多個execExportPng(同資料夾不同fpOut、不同寬)時,各自產出正確寬度且互不覆蓋」——替身以 `FAKE_TEC_BARRIER`(登記數達 3 才讀巨集、寫 png)使 3 個呼叫確定重疊,並以 `mock.timers`(`node:test`)凍結 `Date` 使秒級時間戳必相同,不靠時序;修前 5/5 紅、修後 10/10 綠。
