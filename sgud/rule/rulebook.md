# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

## 分冊索引

2026-12-30 起依類型分冊(只搬移,條號、節號、標題與內容不變).他處所引之「rulebook.md 之某條」依下表找到所在之檔.新增時編號續用、寫入所屬分冊,並更新本表.

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook.md`(本檔) | writeTecplot、readTecplot、convertColumn、convertLay、parseViewData、parseSliceData | R-WT-01~10、R-COL-01、R-LAY-01~03、〈盤查報告 w-mesh-tecplot 站〉 |
| `rulebook_execExportPng.md` | execExportPng 之輸入檢測、時限、搬移、暫存檔、訊息與測試替身 | R-EXPNG-01~11 |

## writeTecplot、readTecplot、convertColumn、convertLay 之輸入檢測與寫出安全(第 916 項,2026-12-06)

需求出處:主控每日 wsemi 下游盤查(12-05 批)之缺陷 M4 與附帶發現:`convertColumn` 數字字串相接、`writeTecplot` 先開檔才驗資料(throw 時既有輸出檔已截斷、串流不結束)、節點 `null` 使欄位錯位、`name` 含引號破壞 ZONE 列、`readTecplot` 空殼 resolve `null`、slice 範本經 `sep` 失去縮排與空行。同族 w-mesh-vtk 1.0.76 之作法(無效值於開檔前帶索引 reject、暫存檔再改名)為參照。依 dspec〈輸入參數之檢測機制〉K2、K4、K8、K9、V17、V19、V20。

### R-WT-01 檢測先於任何副作用:全部通過才開檔

- 規則:`writeTecplot` 依序檢測 `mnes`、`fpOut`、各 mne(`chkMne`:name→nodes→eles→節點內容→元素內容),**全部**通過後才建立暫存檔;任一無效即 `throw Error`(async 函數即 reject),不建立任何寫入串流、不動既有輸出檔、資料夾內不多出任何檔。訊息一律為 V19 形式 `invalid <名稱>: must be …`,只帶參數名、索引與種類,不回顯輸入值(K9):`invalid mnes: must be a non-empty object or array`、`invalid mnes[i].name: must be a non-empty string`、`invalid mnes[i].nodes: must be a non-empty array`、`invalid mnes[i].eles: must be a non-empty array` 及 R-WT-02~05 所列者(晚於 1.0.107;該版以前前四者為 `mnes is not an effective object or array`、`invalid name`、`nodes is not an effective array`、`eles is not an effective array`,不帶索引)。`mnes`(陣列形式)、`nodes`、`eles` 是否為非空陣列以 wsemi `isarr1`(陣列且長度至少 1)判定,**不用 `isearr`**:後者對只有一個元素而該元素為 `null`、`{}`、`''` 等之陣列回 `false`,該元素即得不到帶索引之訊息,與多元素時不同。多筆時第 i 個 mne 無效,前面各 mne 不得已寫出;兩者(fpOut 與 mne)皆無效時回 fpOut 之訊息。每個 mne 之 `name`、`nodes`、`eles` 只讀取一次(K4:`chkMne` 回傳檢測過之值,寫出階段重用同一份,不再讀)。
- 盤點:`rg -n "chkMne|chkPath|bdw.create|new Error" src/WMeshTecplot.mjs`;判準:`bdw.create(` 只出現 1 處且位於所有 `chkMne`、`chkPath` 呼叫之後。`rg -n "isearr" src` 只有註解 1 行;`rg -n "isarr1\(" src` 為使用 3(mnes、nodes、eles),已套 3/3。
- 站點全集:`bdw.create` 1 處(已套 1/1,位於檢測之後);`throw new Error` 於 `chkMne` 內 8 處(name 2、nodes 1、eles 1、x/y/z 1、mat/type 1、ele.nodes 陣列 1、ele.nodes 編號 1,各 1 站)與 `writeTecplot` 內 4 處(mnes、fpOut 訊息、fpOut 資料夾、fpOut 之 Windows 名稱),另有目標種類之 `throw e` 1 處(R-WT-06),皆於開檔前。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈invalid …〉各群之 `wantReject`(斷言 reject 為 Error 且訊息全文、`fs.createWriteStream` 呼叫 0 次、既有檔內容不變、資料夾無他檔);「an array whose only element is invalid gets the message with the index …」(單一無效元素與多元素時同一訊息);〈fpOut〉之檢測順序案(fpOut 與 mne 皆無效回 fpOut 訊息);〈writing is all-or-nothing〉之「只讀一次」案(以 getter 計 name、nodes、eles 各被讀 1 次且輸出等於預期)。

### R-WT-02 node 之 x、y、z 必為有效數字;mat、type 缺漏為 0、有給須為有效數字(K4、K8)

- 規則:`isenum`(`wsemi`)判定;缺漏(`undefined`,含明確給 `undefined`)、`null`、`NaN`、`±Infinity`、非數字字串(`'abc'`、`''`、`'-'`、`'NP'`、`'0x10'`、`'1e400'`、`'Infinity'`、`'true'`)、布林、物件、陣列、BigInt、包裝物件一律無效;**不以 0 取代**(K8)。有效之數字字串以 `Number()` 轉為數字再寫出(K4,`' 12 '` 寫 `12`)。`mat`、`type` 缺漏(`undefined`)寫 `0`,有給(含 `null`)須為有效數字,**不限整數**(Tecplot 變數為浮點,既有輸出可含小數,與 w-mesh-vtk 之「整數」不同)。node 非物件(`null`、數字、字串、陣列)以 x 無效報告。訊息 `invalid mnes[i].nodes[j].<k>: must be a valid number`。數值以雙精度浮點數表示:位數超過者(如 `'9007199254740993'`)寫出最接近之雙精度值(`9007199254740992`),不拒收、不原字串照寫(README、JSDoc 已載)。
- 殘餘:節點之 5 個欄位於檢測與複製(`copyMne`)各讀一次,只有存取器(getter)可使兩次不同;各 mne 之 `name`、`nodes`、`eles` 已只讀一次(R-WT-01)。
- 盤點:`rg -n "isenum|Number\(get" src/WMeshTecplot.mjs`;`Number(get` 5 處皆於 `copyMne` 內
- 站點全集:檢測 2 處(x/y/z 迴圈、mat/type 迴圈)、寫出轉換 5 處(`Number(get(node, …))`)——已套 5/5;寫出與檢測之欄位集合相同(x、y、z、mat、type)。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈invalid node values〉:x、y、z 各 21 種無效值(`BAD_NUMS`)＋缺漏＋明確 `undefined`,mat、type 各 21 種,非物件 node 5 種,多筆索引;數字字串轉換一案(含 `' 12 '`、`'1e3'`、`'010'`、`'+7'`、`'.5'`、`'5.'`);雙精度一案(「the number is a double-precision number …」)。

### R-WT-03 ele 之 nodes 必為 8 個 1~節點數之整數編號(`ET=brick`)

- 規則:`get(ele, 'nodes')` 須為一般陣列(`isarr`,只收 `[object Array]`;型別化陣列如 `Int32Array` 拒收——舊版以 `join` 偶然可寫出,README〈Breaking changes〉已載)且恰 8 個(`NODES_PER_ELE`),每個以 `iseint(v, { min: 1, max: nd })` 判定(`nd` 為**同一 mne** 之節點數;整數字串亦可,寫出轉為數字)。ele 非物件或缺 `nodes` 以陣列無效報告。訊息 `invalid mnes[i].eles[j].nodes: must be an array of 8 node numbers`、`invalid mnes[i].eles[j].nodes[k]: must be a node number (an integer from 1 to the number of nodes)`。同一 ele 內重複編號(退化六面體)不拒收(屬網格品質)。
- 盤點:`rg -n "NODES_PER_ELE|iseint|Number\(vs" src/WMeshTecplot.mjs`;寫出轉換 `Number(vs[k])` 1 處,於 `copyMne` 內
- 站點全集:檢測 2 處(陣列、編號)、寫出轉換 1 處——已套 3/3。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈invalid element nodes〉5 案(缺漏／非陣列／個數不符、ele 非物件、8 個位置逐一 × 12 種無效值、邊界 1 與節點數、節點數取同一 mne 者)。

### R-WT-04 name 不得含會破壞 ZONE 列之字元:拒收,不跳脫

- 規則:`name` 須為有效字串(`isestr`,否則 `invalid mnes[i].name: must be a non-empty string`),且不得含雙引號 `"`、反斜線 `\`、控制字元(`\x00-\x1f`、`\x7f`,含 CR、LF、Tab),否則 `invalid mnes[i].name: must be a single-line string without double quotes, backslashes or control characters`。空白、逗號、單引號、非 ASCII 照常寫出。
- 依據(拒收而非跳脫):`ZONE T="<name>"` 以雙引號括住標題,`"` 會提早結束標題而使其後文字成為 ZONE 參數(標題注入),換行會拆行;Tecplot 文字以反斜線為跳脫字元(`\"`、`\\`)之規則來自記憶,**本機無 Tecplot 且不連網,無法驗證**,錯誤之跳脫會寫出與使用者所給不同之標題,故拒收為唯一不依賴未驗證知識之作法。反斜線一併拒收(結尾之反斜線會跳脫收尾引號),代價為「本就含反斜線之名稱」由照寫改為拒收(README〈Breaking changes〉已寫;是否放寬為只拒結尾反斜線待主控裁示,見 state.md〈四〉)。
- 盤點:`rg -n "RE_BAD_NAME" src/WMeshTecplot.mjs`;站點:定義 1、使用 1。
- 狀態:已套。
- 測試:`test/write.test.mjs`〈name〉13 種(含標題注入、CR、LF、CRLF、Tab、NUL、0x1f、DEL、結尾反斜線)＋多筆索引;合法名稱(空白、逗號、單引號、中文、斜線)原樣寫出一案。

### R-WT-05 fpOut

- 規則:`chkPath(fpOut, 'fpOut', { nonBlank: true })`(非字串、空字串、純空白、含 NUL 皆無效,訊息為 wsemi 之 V19 原文);再拒收以 `/` 或 `\` 結尾者與既存資料夾(`invalid fpOut: must be a file path`)。受保護路徑全集(磁碟根、UNC 分享根、裝置路徑)屬 wsemi 內部判定,由 `fsBuildWriteStreamText` 與 `fsRenameFileSafe` 拒收(以 reject 字串回報),本套件不自寫。Windows 上名稱不可用者見 R-WT-09,相對路徑見 R-WT-10。
- 盤點:`rg -n "chkPath|fsIsFolder" src/WMeshTecplot.mjs`;站點 2。狀態:已套。
- 測試:`test/write.test.mjs`〈fpOut〉7 案(7 種無效值、5 種資料夾與尾分隔形、檢測順序,及 R-WT-09 之 3 案、R-WT-10 之 1 案)。

### R-WT-09 輸出檔名不為 Windows 所接受者,先於任何副作用拒絕

- 規則:wsemi `chkPath(絕對路徑, 'fpOut', { winName: true })`(1.9.129 起;1.9.134 起含第二、三類)回傳說明字串或空字串。拒收三類:①任一段名稱以點或半形空白結尾、或為不帶副檔名之保留名(`nul`、`con` 等),`invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space` ②檔名含控制字元或 `<>:"|?*`,`invalid fpOut: must not contain a name with control characters or <>:"|?*` ③上層資料夾名含同類字元,`invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*`。`writeTecplot` 於 `fpOut` 檢測內(各 mne 之前、暫存檔之前)、`execExportPng` 於執行 Tecplot 之前、`convertLay` 於讀取來源 lay 之前呼叫(後者之參數名為 `fpOutLay`),非空即 `throw new Error`。既存之此類舊檔(舊版寫出)不得被刪除或改動。非 Windows 不拒任何名稱。
- 判準須與實際取代輸出檔之 wsemi 寫檔函數相同,不得多拒寫得出之名稱(`nul.txt`、`con.dat`):`isFileName` 之 `win32Strict` 與未給 `atomic` 之 `fsChkFileTarget` 皆另拒此類,不可用;亦不自寫名稱清單。給 `atomic: true` 之 `fsChkFileTarget` 則放行 `nul.txt`(wsemi 1.9.136 實測),但另於入口拒收唯讀、上層資料夾不存在、檔名過長之目標;`writeTecplot` 現於寫暫存檔時或取代時才回報此三種,是否改用待裁示(state.md〈四〉)。孤立代理碼元不在 `winName` 之內,於寫檔時由 wsemi 拒收。原以替代 `fs` 呼叫 `fsRenameFileCore` 取得該判定之 `src/chkOutName.mjs`,於 wsemi 公開 `winName` 後移除(504 種路徑比對:只有 `\\.\` 裝置路徑之訊息不同,該類原即於寫入時被拒)。
- 盤點:`rg -n "winName: true" src` 應 3 處(`WMeshTecplot.mjs`、`execExportPng.mjs`、`convertLay.mjs` 各 1),已套 3/3。
- 測試:`test/write.test.mjs`〈fpOut〉之「on Windows, a name in the path that ends with a dot …」(6 種名稱、舊檔不變、未開任何串流、先於各 mne)、「on Windows, a name in the path with a control character …」(9 種字元 × 檔名與上層資料夾名,同前之斷言)與「a name is rejected only when the file functions of wsemi reject it …」(11 種名稱與 `fsWriteText` 逐一對照);`test/api-execExportPng.test.mjs` 之「Windows上fpOut之任一層名稱…」(三類;Tecplot 未執行、舊檔不動)與「保留名帶副檔名(nul.png)…」;`test/unit-convertLay.test.mjs` 之「fpOutLay」(三類,先於讀取來源 lay)。

### R-WT-10 相對路徑依呼叫當時之工作目錄解讀(晚於 1.0.110 記為規則)

- 規則:對外入口所收之每一個路徑,於檢測之後、第一次 `await` 之前定為絕對路徑,其後(暫存檔、取代、子行程、回報之前的讀檔)只用該值;呼叫後改變工作目錄不得使讀、寫、執行落在別的資料夾。全同步而無等待之函數可直接用原字串。先檢測再轉(空字串與純空白不得先變成工作目錄);訊息只帶參數名,或維持使用端所給之字串(`can not move exported png to fpOut[…]`)。
- 轉法:`fpOut`、`fpLay` 用 `path.resolve`,`opt.fpExe` 用 wsemi `fsGetAbsPath`。兩者對相對路徑之結果在 Windows 相同;已為絕對路徑者,前者會改寫分隔字元並依字面消去 `..`,後者原樣。`fpOut`、`fpLay` 維持 `path.resolve`:名稱檢測、暫存檔與取代須用同一解析後路徑(R-WT-06),且交給 Tecplot 之 lay 路徑寫法不變。
- 站點全集(入口 × 路徑,共 9 列:已套 5、刻意不套 2、不適用 2):

  | 入口 | 參數 | 定案處 | 判定 |
  |---|---|---|---|
  | `writeTecplot` | `fpOut` | `fpAbs`,第一次 `await` 之前;暫存檔取其資料夾 | 已套 |
  | `execExportPng` | `fpLay` | `path.resolve`,同步段;以絕對路徑交給 Tecplot | 已套 |
  | `execExportPng` | `fpOut` | `fpOutAbs`,同步段;暫存複本取其資料夾 | 已套 |
  | `execExportPng` | `opt.fpExe` | `fsGetAbsPath`,同步段(R-EXPNG-11) | 已套 |
  | `execExportPng` | 工作目錄(暫存巨集、暫存 png、`batch.log`、子行程) | `fdWork`,同步段;子行程於同一輪啟動,承接當時之工作目錄 | 已套 |
  | `convertLay` | `fpInLay`、`fpOutLay` | 全同步,無等待 | 刻意不套 |
  | `parseViewData`、`parseSliceData` | `fpLay` | 全同步,無等待 | 刻意不套 |
  | `convertLay` | 內建範本 | 依模組位置(`import.meta.url`),與工作目錄無關 | 不適用 |
  | `readTecplot` | `fpDat`、`fpOut` | 未實作,一律 reject | 不適用 |

- 盤點:`rg -n "path\.resolve\(|fsGetAbsPath\(|process\.cwd\(" src`(`path.resolve(` 5 處:`WMeshTecplot.mjs` 1、`convertLay.mjs` 1、`execExportPng.mjs` 3;`fsGetAbsPath(` 1 處;`process.cwd(` 1 處),判準:`WMeshTecplot.mjs`、`execExportPng.mjs` 內者皆位於該函數第一個 `await` 之前;`rg -n "await " src/convertLay.mjs src/parseViewData.mjs src/parseSliceData.mjs` 須 0 筆,有者即須改為已套。
- 狀態:已套。
- 測試(皆以子行程於甲夾呼叫後立即改到放有同名檔之乙夾,`test/tools/runAfterChdir.mjs`;斷言結果在甲夾、乙夾逐位不變,並附絕對路徑之對照):`test/write.test.mjs`「a relative fpOut refers to the working directory at the time of the call …」;`test/api-execExportPng.test.mjs`「fpLay、fpOut與opt.fpExe皆為相對路徑時, 呼叫後立即改變工作目錄…」。

### R-WT-06 整檔取代:暫存檔 → 關閉 → 改名;失敗不截斷既有檔、不留半檔、串流必結束

- 規則:寫入與輸出檔同資料夾(同磁碟)之暫存檔,檔名由 wsemi `genTmpFilePath('tmp', { fd, prefix: '<輸出檔名>.' })` 產生(前綴超過 150 個 UTF-8 位元組即截短,故輸出檔名達 255 字元亦寫得出;2026-12-24 前為「輸出檔名＋隨機碼」相接,219 字元起即開檔失敗;輸出檔名含 wsemi 不收為前綴之字元〔如 DEL〕者省略前綴,只影響暫存檔之名稱,照常寫出),`bdw.end()` 之 Promise 與 `pm` 皆等完成(串流已 close)後才 `fsRenameFileSafe(tmp, 目標, { overwrite: true })`;寫入或改名失敗即 `fsDeleteFileSafe(tmp)` 後重拋(寫入失敗拋 `pm` 之 reject 值,改名失敗拋其 `error`;wsemi 1.9.128 起兩者除引數無效外皆為 Error,系統錯誤與狀態不合者帶 `code`,訊息不變,不帶輸入值),目標維持原狀。寫入階段(表頭與各 ZONE 之 `bdw.write`)以 try/catch 包住:同步例外(如串流已銷毀、存取子拋錯)亦先 `bdw.end()`、等 `pm` 與 `pmEnd`、刪暫存檔,再重拋;同步例外與 `pm` 之 reject 並存時優先拋同步例外。**是否失敗以旗標 `bErr` 記錄,不以錯誤值判定**:拋出或拒絕之值可為 `null`、`undefined`、`0`、`''`(如輸入之存取器所拋),以值判斷會把寫了一半之檔當成完成而取代既有檔;該值原樣 reject。暫存與取代用**同一解析後路徑**(`..`)。目標為連結(符號連結、junction)或資料夾時無法取代,於全部檢測之後、開暫存檔之前以 `fsGetEntryKind` 判定而拒收(晚於 1.0.108;連結 `EINVAL`、資料夾 `EISDIR`,訊息同 `fsRenameFileSafe` 所報之 `invalid fpNew: must be a file or not exist`);其後才變成連結或資料夾者,仍由 `fsRenameFileSafe` 拒收。`fsRenameFileSafe` 對引數無效(檔名含孤立之代理字元、Windows 上含冒號)回說明字串,一律包成 `Error` 才拋出(晚於 1.0.108)。多個 mne 寫入同一檔之各個 ZONE,故只有一個暫存檔。成功值為 `undefined`(同舊版)。
- 分段與等候(晚於 1.0.108;同族 w-mesh-vtk 之 `writeVtk`):各行由產生器 `genLines` 逐列產生,每滿 `CHUNK`(1024×1024 個字元,含換行)併為一段,經 `put` 寫入:先 `await bdw.drain()` 等前一段寫出、再 `await nextTurn()`(`setImmediate`)讓出事件圈,才 `bdw.write`,待寫之內容即不隨輸出檔之大小增加(晚於 1.0.109;原為寫入後遇 `false` 才等候)。等候置於寫入之前:組成下一段與寫出前一段可重疊,磁碟較慢時耗時不為兩者相加(10 萬節點,每段延後 20、60 毫秒為改前之 0.86、0.93 倍;不延後 1.03 倍)。`nextTurn` 不可刪:①串流未要求等候時 `drain()` 立即落定而不讓出;②串流失敗時 `drain()` 之落定早於 `pm` 之拒絕,讓出後才看得到 `bFail`。`put` 回串流是否尚未失敗,已失敗即離開迴圈,不再組成其餘文字(錯誤由 `await pm` 取得)。等候期間讓出事件圈,故於第一次等候之前(與呼叫同一輪)以 `copyMne` 把全部數值複製成 `Float64Array`,寫出時只讀副本:呼叫後改動輸入不影響輸出,亦不會把未經檢測之值寫入檔案。
- 殘餘:暫存檔刪除失敗(占用)時殘留不另報;同一目標之並行寫入未處理(後完成者取代先完成者,與舊版「互相截斷」相比無半檔);數值之副本每節點 40 位元組、每元素 64 位元組,於寫出期間佔用。
- 盤點:分段與等候 `rg -n "bdw\.(write|drain)\(|copyMne\(|genLines\(" src/WMeshTecplot.mjs`,`bdw.write(`、`bdw.drain(` 各 1 處,皆於 `put` 內;`rg -n "await put\(" src` 2 處(滿一段者 1,回 `false` 即離開;其餘 1)。連結與資料夾 `rg -n "fsGetEntryKind\(" src` 1 處,位於 `genTmpFilePath(` 之前。拋出 wsemi 回傳之 `error` 者 `rg -n "r\.error" src`:`WMeshTecplot.mjs`、`convertLay.mjs` 各 1 處拋出,皆先判 `instanceof Error`。`rg -n "fpTmp|fsRenameFileSafe|fsDeleteFileSafe|await pm" src/WMeshTecplot.mjs`;失敗之判定:`rg -n "bErr|catch \(" src/WMeshTecplot.mjs`,`catch` 2 處皆設 `bErr`。`src/` 其餘 `catch` 3 處(皆於 `execExportPng.mjs`)不以錯誤值判定成敗:2 處回固定值,1 處(`runTecplot`)以 `onTrace` 之旗標判定後重拋(`rg -n "catch \(" src` 共 5 處)。
- 站點全集:暫存路徑 1、串流建立 1、等待 `pm`/`pmEnd` 2、失敗刪除 2、改名 1——已套。
- 狀態:已套。
- 測試(分段與等候):`test/write.test.mjs`〈the text is written in pieces of about 1 MB …〉9 案(小網格一次寫完;恰滿 1 MB 之行為段界、恰 2 MB 為兩段;多個網格共用分段且次序不變;以寫入極慢之替身證明待寫量約為一段而非整份輸出;前一段寫完之前下一段已組成、寫完之後才交給串流;串流從未要求等候時每段之前仍讓出事件圈;第 1、2 次寫入失敗與開檔失敗後至多再組成一段;寫出期間改動輸入不影響內容;上層不存在且多段時以 `ENOENT` reject 而無未處理之拒絕)。
- 測試:`test/write.test.mjs`〈writing is all-or-nothing〉18 案(目標於檢測期間變成資料夾者於開暫存檔前拒收;寫出期間變成連結者改名時拒收;只有 wsemi 才拒之檔名以 `Error` reject 且不留暫存檔;寫入階段拋出 `null`、`undefined`、`0`、`''`、`false`、`NaN`、Error 皆為失敗而舊檔不變、串流以 `undefined` 或 `null` 失敗亦同、同步例外優先於其後之串流錯誤、含不收為前綴之字元之檔名照常寫出、長檔名〔219、255 字元、中文 253 位元組〕寫得出且暫存檔名不超過 255 位元組、第 2 個 zone 無效不截斷、無串流殘留〔斷言 `createWriteStream` 0 次〕、寫入階段同步拋錯〔串流已結束、暫存檔已刪、舊檔不變〕、只讀一次、成功只留目標、獨占鎖目標〔僅 Windows;探測只改名一次,未被擋則改回並略過〕、close 先於 rename、junction〔未開任何串流〕、串流中途注入失敗〔斷言 reject 原因〕、失敗〔驗證失敗與 I/O 失敗各一〕後可再寫同目標且位元組等於預期)。

### R-WT-07 readTecplot 空殼:明確 reject

- 規則:`readTecplot` 一律 `reject Error('readTecplot is not implemented')`,不讀檔、不 `console.log`、不建立輸出檔、不以 `resolve(null)` 假裝成功(與 `readVtk` 一致)。公開函數仍匯出(簽章不變)。
- 盤點:`rg -n "not implemented|console.log" src/WMeshTecplot.mjs`;狀態:已套。
- 測試:`test/read.test.mjs` 3 案(各種引數皆 reject 同訊息、不輸出 console 且不建檔、匯出鍵不變)。

### R-WT-08 合法輸入之輸出逐位不變

- 規則:有效數字之輸入(含負數、小數、指數、`-0`、字面數字字串 `'10'`)寫出之位元組與舊版相同;`mat`、`type` 缺漏寫 `0`;node、ele 之多餘鍵忽略;多筆為同檔之多個 ZONE。**唯一有意之差異**:非規範形式之數字字串改以其數值寫出(`' 12 '`→`12`、`'1e3'`→`1000`)。
- 證據:全樣本(`_mesh/mesh.json` 4021962 節點、667786 元素,411 MB)經 `writeTecplot` 之輸出與 `_mesh/cv2tecplot.dat`(140240246 位元組)逐位相同(舊版與新版各驗一次);小樣本 22 案(真實樣本最小子集,預期行取自該 `.dat` 之對應行)新舊版皆綠;L3 對拍 400 筆隨機合法輸入整個輸出樹雜湊相同。
- 測試:`test/api-fullSample.test.mjs`(無 `_mesh` 時略過)、`test/write.test.mjs`〈valid input〉。

### R-COL-01 convertColumn 之輸入檢測(K4、K8)

- 規則:`eles` 須為陣列(`Array.isArray`;空陣列回空 nodes 與空 eles,此空結果不能直接交 `writeTecplot`,後者拒收空陣列,README 與 JSDoc 已載);各元素須為物件;`x、y、z、dx、dy、dz` 以 `isenum` 判定並 `Number()` 轉換後才運算(舊版 `xc + dx / 2` 對字串為相接,`x:'10'` 得 `'100.5'`),缺漏、`null` 皆無效(舊版以 0 取代);`mat、type` 缺漏為 0、有給須為有效數字。數值以雙精度浮點數表示(同 R-WT-02)。同步函數,無效 `throw Error`(`invalid eles: must be an array`、`invalid eles[i]: must be an object`、`invalid eles[i].<k>: must be a valid number`)。
- 盤點:`rg -n "getNum\(|isenum" src/convertColumn.mjs`;站點:`getNum` 8 處(6 必給、2 預設 0),已套 8/8。狀態:已套。
- 測試:`test/unit-convertColumn.test.mjs`(合法 5 案〔含空陣列之結果為 `writeTecplot` 所拒、雙精度〕、數字字串 2 案、無效 9 案)。

### R-LAY-01 convertLay slice 型保留範本之縮排、空行與換行

- 規則:slice 型逐行處理範本用 `split(c, '\n')`(wsemi),**不用 `sep`**(`sep` 會 trim 各行並剔除空行,輸出失去縮排、空行且 CRLF 變 LF,與 `:64` 註解「保留範本縮排與換行」相反);以 `/=[^\r\n]*/` 只換等號後之值,`join('\n')` 原樣接回。mesh、hole 型不經此段,本就逐位保留。`parseSliceData`、`parseViewData` 解析**來源 lay** 仍用 `sep`(逐行 trim 供鍵值比對,不寫出)。
- 盤點:`rg -n "sep\(|split\(" src/convertLay.mjs src/parseSliceData.mjs src/parseViewData.mjs`;`convertLay.mjs` 內 `sep` 0 處、`split` 1 處。
- 未驗證:Tecplot 是否接受舊版失去縮排之 slice lay(盤查 U3,本機無 Tecplot);新版輸出之版面與範本一致。
- 替換不得使值內之 `$&`、`$$` 等被當成替換樣式:佔位符用 wsemi `replace(c, 佔位符, 值)`(逐字、全部取代),切片數值以**函數**給值(`replace(re, () => …)`)。盤點:`rg -n "replaceAll\(|replace\(" src/convertLay.mjs` 應 2 處(各 1),`replaceAll(` 0 處。四參數之檢測見 R-LAY-02。
- 狀態:已套。
- 測試:`test/unit-convertLay.test.mjs`(輸出等於來源 lay〔範本填入 19 鍵與 fn、改切片數值〕逐位相同、改動行保留縮排與 CRLF、來源無切片區段時範本預設原樣並提醒、mesh/hole 逐位、`fnInDat` 含替換樣式者逐字寫出〔三種 type〕)。

### R-LAY-02 convertLay 之四個參數先檢測才讀寫;輸出整檔取代;未帶入之切片設定須提醒(晚於 1.0.107)

- 規則一(檢測):依序檢測 `fpInLay`(格式)→`fnInDat`→`type`→`fpOutLay`(以上 `chkInput`)→`fpOutLay` 之上層資料夾已存在(`chkFdOut`,晚於 1.0.108)→`fpInLay` 之檔案存在,全部通過才讀取範本與來源 lay;無效即 `throw Error`,不讀檔、不建立檔案、不動既有輸出檔,訊息只帶參數名與種類。`fpInLay` 為 `chkPath` 之 V19 原文與 `must be an existing file`(`chkFpIn`,見 R-LAY-03);`fnInDat` 為 `must be a non-empty string`,含單引號、雙引號或控制字元者 `must be a single-line string without quotes or control characters`(範本以引號括住名稱,反斜線照舊接受);`type` 為 `must be one of 'mesh', 'hole', 'slice'`;`fpOutLay` 為 `chkPath` 之原文、`must be a file path`(既存資料夾、以分隔符結尾)與 R-WT-09 之名稱訊息。上層資料夾以 wsemi `fsChkFileTarget`(`atomic`、`createParent: false`、`followLink: true`,與規則二之寫入同一實作、同一選項)判定,只取 `invalid fpOutLay: must be in an existing folder` 一種結果(`code` 為 `ENOENT`,上層為檔案者 `ENOTDIR`);其他不可寫入之情形(如唯讀檔)仍由寫入時回報,不改變其先後。
- 規則二(寫出):輸出以 wsemi `fsWriteTextAtomic(fpOutLay, c, { name: 'fpOutLay', createParent: false, followLink: true })` 整檔取代,失敗時既有檔不變、不留暫存檔;不以 `fs.writeFileSync` 寫輸出。`createParent: false`:上層資料夾不存在者照舊視為失敗,不代為建立;`followLink: true`:輸出為指向檔案之連結時照舊寫入其所指之檔而連結保留。`fpOutLay` 與 `fpInLay` 同一檔者可用(先讀完才寫)。
- 規則三(提醒):slice 型之來源缺少而沿用範本預設者、來源有值而範本無對應處故未寫入輸出者,兩者皆列於同一則 `console.log`(`[convertLay] slice提醒: …`,寫明是哪些設定鍵),訊息不含來源 lay 之路徑;兩者皆無則不輸出。
- 盤點:`rg -n "writeFileSync|fsWriteTextAtomic\(" src` 應為 `convertLay.mjs` 之 `fsWriteTextAtomic(` 1 處與 `execExportPng.mjs` 之巨集暫存檔 `fs.writeFileSync(` 1 處(另 1 行註解);`rg -n "RE_BAD_FN|chkInput|chkFdOut" src/convertLay.mjs` 為定義與使用各 1(另註解),`chkFdOut(` 之使用位於 `chkFpIn(` 之前;`rg -n "console.log\(" src/convertLay.mjs` 1 處。
- 殘餘:來源 lay 存在而讀取失敗(如權限不足、於檢測後被移走)時,為 Node 之原生錯誤。
- 狀態:已套。
- 測試:`test/unit-convertLay.test.mjs`〈fpInLay and fpOutLay: checked before reading or writing anything〉3 案(順序案以 `fs.readFileSync` 之呼叫數 0 為證並附對照;`fpOutLay` 案之來源 lay 為無法解析者,證明先於讀取來源)、〈fpOutLay is replaced as a whole〉9 案(寫到一半失敗、同一檔、相對路徑、上層不存在、上層資料夾先於來源 lay〔三種 type × 來源不存在、無法解析、有效 × 上層不存在、上層為檔案,讀檔 0 次〕、上層為目錄連結者可用、只有 wsemi 寫檔函數才拒收之位置、junction、檔案連結〔無建立權限時略過〕)、〈fnInDat〉3 案、〈type〉1 案、〈slice …〉之提醒 3 案。

### R-LAY-03 parseViewData、parseSliceData 與輸入檔之檢測(晚於 1.0.107)

- 規則:讀取使用端所給之檔案或把它交給外部程式之前,一律先經 `src/_chkFpIn.mjs` 之 `chkFpIn(fp, 名稱)`(`chkPath` 之 `nonBlank`,再以 `fsIsFile` 依連結所指判定存在):無效即拋 `invalid <名稱>: must be …`,檔案不存在或為資料夾者 `must be an existing file`,訊息不含路徑(未先檢測時,讀檔之原生錯誤其訊息含完整路徑)。`parseViewData` 之 19 鍵須為有效之十進位數字(`isenum`;`isnum` 會收 `0x10`、`1e400` 等,不可用),缺少或無效者 `invalid <鍵>: must be a valid number`,不回顯其值;回傳值為去頭尾空白之字串,寫法照來源。`parseSliceData` 只回傳解析到之鍵,缺者不拋錯;解析到者須有效(晚於 1.0.108):切片座標以同一判定 `isenum`(`invalid SLICE1_START_X: must be a valid number`),中間切片數以 `iseint`(`invalid SLICE1_NUMINTER: must be an integer`),範本無對應處之設定亦同,不回顯其值。
- 盤點:`rg -n "chkFpIn\(" src` 應 4 處(`convertLay`、`parseViewData`、`parseSliceData`、`execExportPng` 各 1),已套 4/4;`rg -n "readFileSync\(" src` 應 4 處:範本 1、`batch.log` 1、來源 lay 2(後 2 處皆在 `chkFpIn` 之後);`rg -nw "isnum" src` 應 0 處。
- 已知落差:來源 lay 之 `XDETAIL` 等區塊於 `RANGEMIN` 之前有他行(如 `SHOWAXIS`)者,`parseViewData` 判為缺少而拋錯(只認固定之行序,新舊版皆然)。
- 狀態:已套。
- 測試:`test/unit-convertLay.test.mjs`〈the view settings of the source lay〉5 案(含來源 lay 為連結者照常讀取:檔案連結須有權限才能建立,以真實目錄連結之狀態代替其 `lstat` 結果);〈slice …〉之切片值 2 案(無效值 31 組各給 `convertLay` 與 `parseSliceData`,既有輸出檔不變,`mesh` 型不受影響;有效值照來源之寫法寫出)。

### 盤查報告 w-mesh-tecplot 站(MT1~MT11)之處置

- MT6 = M4① → R-COL-01;M4② → R-WT-01、R-WT-06;M4③ → R-LAY-01;§2 三點 → R-WT-02、R-WT-04、R-WT-07。
- MT1 → R-LAY-03;MT2~MT4 → R-EXPNG-08;MT5 → R-LAY-01;MT7(`batch.log` 之 `split`＋`trim` 改用 `sep`,結果相同)→ R-EXPNG-04。皆已處理(晚於 1.0.107)。MT8~MT11 盤查已判保留(D 類,R-EXPNG-01)。
