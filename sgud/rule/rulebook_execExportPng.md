# 規則帳本:execExportPng(lay 輸出 png)

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## execExportPng(Gitea #148)

需求出處:使用端於重產展示圖時發現(Gitea #148)。覆寫為使用者裁定(重產至同名 png 為常見用法),不採「已存在即拋錯」。wsemi 之 `fsRenameFile` 於目的檔已存在時回 error 而不改名,屬 wsemi 設計,不改、不繞。

### R-EXPNG-01 fpOut 為檔案時覆寫,移檔分三步、結果必檢查(主控裁定,2026-11-15)

- 規則:產出之 png(位於 cwd)移至 fpOut 時,因 wsemi `fsRenameFile` 以 `fs.renameSync` 改名(Windows 跨磁碟必失敗)且目的檔已存在時回 error 不改名,分三步,每步回傳之 `error` 皆須檢查:
  1. 以 wsemi `fsCopyFile` 複製到 fpOut 同資料夾之暫存複本 `_tecplot_out_*.png`(名稱見 R-EXPNG-07;上層資料夾不存在時由 `fsCopyFile` 建立,維持「上層資料夾自動建立」);失敗即 throw、清除可能之殘檔,舊 fpOut 不動。
  2. fpOut 為檔案則 `fsDeleteFile`(覆寫);失敗即 throw、清除暫存複本,舊 fpOut 不動。
  3. 同資料夾內 `fsRenameFile` 暫存複本 → fpOut;失敗即 throw:**舊檔已於步驟 2 刪除者保留暫存複本(新圖)並把其路徑寫入訊息(`the exported png is kept at [<路徑>]`,置於訊息末)**;舊檔未被刪者(fpOut 不存在、為資料夾等)清除暫存複本。
  步驟 2 之「fpOut 是否為檔案」以 `isFileSafe` 判斷:判斷所用之狀態查詢拋錯(例如他行程於前後兩次查詢之間移走檔案、或 `lstat` 回報不存在以外之錯誤而 `stat` 可取得)時視為非檔案,不外拋(否則錯誤無前綴且暫存複本殘留)。wsemi `fsIsFile` 之內部實作隨版本而異(1.9.85 先 `stat` 再 `lstat`;1.9.86 起依 R-FS-ENTRY-01 只以 `lstat` 判定,ENOENT 回 false 不拋),**本規則之保證不依賴它用哪種查詢、查幾次**:他行程於步驟 2 之判斷前後移走或換掉 fpOut,結果必為新圖就位,或以搬移前綴 throw 且暫存複本不殘留(舊檔已於步驟 2 刪除而步驟 3 失敗者,依上列保留暫存複本),不得外洩無前綴之原始錯誤。暫存複本應清除而清除失敗(`rmCopy` 取得 `fsDeleteFile` 之 error)時,於訊息末寫明 `; the temporary copy [<路徑>] could not be removed: <原因>`。各步與清除之 `<原因>` 一律以 wsemi `getErrorMessage(error)` 取文字(wsemi 以字串或 Error 回報),不直接相接(會多出 `Error: `);盤點:`rg -n "\.error\}" src/execExportPng.mjs` 須 0 筆,`rg -c "getErrorMessage\(" src/execExportPng.mjs` 為 5 處。
  所有分支之訊息皆以 `can not move exported png to fpOut[` 開頭。Tecplot 巨集內之匯出路徑維持 cwd 下之暫存 png(fpOut 資料夾可能含非 ASCII 字元,Tecplot 2013 之處理本機無法驗證,不改)。暫存複本之名與 cwd 暫存 png(`_tecplot_pic_`)不同前綴,使 fpOut 位於 cwd 時兩者不相撞。
- 路徑:`fpLay` 與 `fpOut` 於第一次 `await` 前即以 `path.resolve` 固定為絕對路徑(`fpOutAbs`;訊息仍顯示呼叫端給定之字串),`await` 期間 cwd 被改動不得使覆寫(含刪舊檔)落在別的資料夾;無效之 `fpLay`、`fpOut` 於 resolve 之前即拒絕(R-EXPNG-08)。
- 盤點:`rg -n "fsCopyFile\(|fsRenameFile\(|fsDeleteFile\(|path.resolve\(" src/execExportPng.mjs`(複製 1、改名 1、刪除 2〔刪舊檔、`rmCopy`〕、`path.resolve` 3〔名稱檢測、`fpLay`、`fpOutAbs`〕)
- 站點全集:`src/execExportPng.mjs` 之 `moveToOut`:複製 1 處、刪舊檔 1 處、改名 1 處(皆用 `fpOutAbs`)——已套 3/3;`moveToOut` 內另有 3 處 `rmCopy(fpCopy)` 為暫存複本之清除(步驟 1 失敗、步驟 2 失敗、步驟 3 失敗且舊檔未刪);`execExportPng` 之 `finally` 內 2 處為 cwd 暫存之清除(見 R-EXPNG-03)。
- 狀態:已套。
- 未涵蓋(依 wsemi 原始碼推演,未測;本機無建立符號連結之權限,實測 `symlink` 回 EPERM):`fpOut` 為符號連結——指向既有檔者 `fsIsFile` 判為非檔案,步驟 3 因目的已存在而 throw(不覆寫連結目標);懸空連結於 wsemi 1.9.85 由底層 rename 取代連結本身,**1.9.86 起 `fsRenameFile` 之目的存在判定改以 `lstat`(R-FS-ENTRY-01:連結本身即為項目),懸空連結亦視為已存在,步驟 3 throw(連結不動、暫存複本清除)**;FIFO/socket 等特殊檔被 `fsIsFile` 判為檔案而會被覆寫(Windows 上無此類檔,不處理)。真實跨磁碟(本 VM 僅單一磁碟)以模擬 `renameSync` 僅同資料夾可用(EXDEV)驗證。
- 測試(`test/api-execExportPng.test.mjs`):「fpOut不存在時產出png(行為不變)」「fpOut已存在時覆寫為新產出之png(同寬但lay內容改變)」「…(不同寬)」「fpLay與fpOut為相對路徑時…cwd改變不影響覆寫之目的檔」「舊fpOut被其他程式鎖住無法覆寫時throw並清暫存且舊檔內容不變」(步驟 2,真實鎖檔)「步驟1複製失敗(含複製到一半留下殘檔)時throw…」「fpOut之上層路徑為檔案而無法複製時throw」「Windows上fpOut之任一層名稱以點或空白結尾、或為保留名時, 於執行Tecplot與刪除舊檔之前throw…」「保留名帶副檔名(nul.png)之fpOut照常產出」(R-WT-09)「步驟3改名失敗而舊檔已刪時,保留暫存複本…」「步驟3改名失敗而無舊檔被刪時…不保留暫存複本」「步驟2判斷fpOut是否為檔案之狀態查詢後, fpOut被他行程移走(真實移除)…」「步驟2判斷fpOut為檔案後、刪除前舊檔被他行程移走(真實移除)…」「步驟1複製後、步驟2判斷前fpOut被他行程換成資料夾(真實操作)…」「步驟2判斷fpOut是否為檔案時狀態查詢拋ENOENT以外之錯誤(lstat回EPERM而stat可取得)…」(以上 4 案取代原「lstat拋ENOENT」謊報案,見 R-EXPNG-05 競爭之模擬)「暫存複本無法清除時, 訊息寫明其路徑與原因」「fpOut與cwd不同磁碟時(模擬renameSync僅同資料夾可用)仍可覆寫fpOut」;真機同名 2 案。

### R-EXPNG-02 失敗訊息之前綴契約

- 規則:Tecplot 未產出 png → `Error`,訊息以 `can not export fpOut[<fpOut>]` 開頭(此前綴為既有契約,不得改);產出之 png 無法移入 → `Error`,訊息以 `can not move exported png to fpOut[` 開頭;Tecplot 啟動失敗或離開碼非 0 → 原樣 reject `execProcess` 回傳之字串(`spawn[...]:`、`code[N]:`),不包成 Error。
- 盤點:`rg -n "can not export|can not move|throw " src/execExportPng.mjs`
- 狀態:已套。
- 測試:同檔「Tecplot未產出png…」4 案與「Tecplot離開碼非0時…」(斷言完整字串 `code[1]:\nfake tecplot failed\r\n`)。

### R-EXPNG-03 暫存巨集與暫存 png 於所有離開路徑清除

- 規則:`_tecplot_export_*.mcr` 與 `_tecplot_pic_*.png`(皆於 cwd)於成功、未產出、無法移入、`execProcess` reject、逾時(R-EXPNG-10)、巨集寫入失敗皆須清除;巨集之寫入與清除皆在同一 `try/finally` 內。同資料夾暫存複本 `_tecplot_out_*.png` 之清除見 R-EXPNG-01(唯一保留者:步驟 3 失敗而舊檔已刪,其路徑在錯誤訊息中)。清除為盡力而為(`fsDeleteFileSafe`:被占用時重試,仍失敗者殘留而不外拋;逾時而被結束之行程可能稍後才放開檔案,故不用不重試之 `fsDeleteFile`)。
- 盤點:`rg -n "fpTempPng|fpTempMcr" src/execExportPng.mjs`;判準:`writeFileSync(fpTempMcr` 位於 `try` 內,`fsDeleteFileSafe(fpTempPng)`、`fsDeleteFileSafe(fpTempMcr)` 位於 `finally` 內。
- 狀態:已套(修前 `execProcess` reject 時巨集殘留)。
- 測試:同檔各案之 `listTemp` 斷言;「Tecplot離開碼非0時…」為修前紅。巨集部分寫入失敗之路徑未測(無法穩定製造)。

### R-EXPNG-04 失敗訊息附 batch.log 之 Err 行

- 規則:未產出 png 時,若本次執行有寫 cwd 之 `batch.log`,訊息尾附 `, batch.log: ` 與該檔以 `Err` 開頭之行(去前後空白,以 ` | ` 串接);「本次有寫」判準為執行前後 `mtimeMs` 或 `size` 任一不同(或執行前不存在而現存在);本次未寫則不附(舊內容之錯誤不得附入)。`batch.log` 路徑於呼叫初始以 `path.join(fdWork, 'batch.log')` 定下(`fdWork` 為當時之 cwd),不隨 await 期間 cwd 變動。
- 殘餘:同毫秒且同大小之覆寫漏附(只影響訊息);若 Tecplot 以附加方式寫入,舊 `Err` 行會一併附入(未驗證)。
- 盤點:`rg -n "batch.log|statFile|getErrOfBatchLog" src/execExportPng.mjs`
- 狀態:已套。
- 測試:同檔「…本次有寫batch.log時訊息附Err開頭之行」「batch.log於執行前已存在且本次內容被覆寫時…」「batch.log被覆寫但修改時間未變(僅大小改變)時…」(替身 `logsamemtime` 模式,隔離 size 比較)「…本次未寫batch.log時,不附舊batch.log之Err行」「…無batch.log時…」;真機第 3 案。

### R-EXPNG-05 測試不下載執行檔;無 Tecplot 時以本機替身實跑

- 規則:本庫測試不下載任何執行檔;替身找得到 csc.exe 而編譯失敗時須 throw(測試轉紅),不得當成略過;替身檢核引數為 `-b <絕對路徑且存在之lay> -p <mcr>`(傳相對路徑或漏旗標時離開碼 3)。`execExportPng` 以 `spawn`(不經 shell)啟動 `fpExe -b <lay> -p <mcr>`,Windows 上 node 無法當替身(`node -b` 回 bad option),`.cmd/.bat` 在 spawn 不經 shell 時 node 拒絕(EINVAL);故以本機 .NET Framework 之 `csc.exe` 編譯一支小替身(`test/tools/fakeTecplot.mjs`),依環境變數 `FAKE_TEC_MODE` 模擬 Tecplot 批次模式之可觀察行為(`hang` 模式:再起一個子行程,兩者各獨占一個鎖檔並持續開著寫了一半之暫存 png,至 `FAKE_TEC_STOP` 所指之檔出現為止,最長 120 秒;鎖檔放開即該行程已結束)。非 Windows 或無 csc 時該組略過。真機案以 `W_MESH_TECPLOT_EXE` 或預設安裝路徑判斷是否略過。
- 測試之臨時檔放 `test/_tmp/api-execExportPng/`,`after` 清除(上層 `test/_tmp` 為空時一併移除)。
- 無法以真實環境穩定製造之系統呼叫失敗(複製失敗、複製到一半留殘檔、步驟 3 改名失敗、跨磁碟 EXDEV),以「Node fs 層之故障注入」製造:測試暫時改寫 `fs.copyFileSync`/`fs.renameSync`(wsemi 與本函數皆以同一 `fs` 物件於呼叫時取用),只讓符合條件(檔名前綴 `_tecplot_out_`、或新舊路徑不同資料夾)之呼叫失敗,其餘委派原函數,`finally` 還原;`execExportPng`、`moveToOut`、wsemi 皆走真實路徑,不替身任何套件內部接縫。注入函數記錄 `hits`(被注入失敗之呼叫引數)與 `calls`(該方法全部呼叫),每案須斷言注入確實命中(及命中之來源/目的),避免注入未生效而斷言仍因他故成立(外審 #7)。
- **模擬「他行程競爭」不以替身謊報狀態查詢**(2026-11-29,wsemi 1.9.86 連動後原「令 `fs.lstatSync(fpOut)` 拋 ENOENT」案轉紅):謊報之 ENOENT 同時騙過步驟 3 改名前之「目的是否存在」檢查,而 `fsIsFile` 與 `fsRenameFile` 各用 `stat` 或 `lstat` 隨 wsemi 版本而異,測試因此耦合於 wsemi 之內部呼叫順序。改以測試內之 `raceFs`(於指定 fs 呼叫之前或後執行一次**真實**檔案操作〔移除、換成資料夾〕,不改變任何呼叫之結果;觸發點同列 `statSync` 與 `lstatSync`)製造競爭,並以 `state.fired` 斷言競爭確實發生;「判斷本身失敗」以 `injectFs` 令 `lstatSync` 回 EPERM(非「不存在」,`stat` 可取得)製造,斷言只取各版皆成立之契約(不外洩原始錯誤、不殘留暫存複本、舊檔不動或新圖就位)。驗證:對 wsemi 1.9.85(`npm pack` 解於 `./tmp` 鏡像根,依賴由上層解析)與 1.9.86 皆綠;變異(`isFileSafe` 去 try/catch〔1.9.85 轉紅 2 案、1.9.86 僅 EPERM 案紅,因 1.9.86 之 `fsIsFile` 對 ENOENT 不拋〕、`isFileSafe` 改為舊 `fsIsFile` 之形狀〔`stat` 拋則 false,再 `lstat` 且不攔錯〕、步驟 3 失敗不清暫存複本、刪舊檔改裸 `unlinkSync`)於兩版皆使至少 1 案轉紅。
- 狀態:已套。

### R-EXPNG-06 `batch.log` 位置(主控裁定維持現況,2026-11-15)

- 現況:Tecplot 批次模式把 `batch.log` 寫於 spawn 時之 cwd(即呼叫端 cwd);成功時亦寫,故呼叫端於專案根目錄執行即在根目錄留下此檔。
- 裁定:維持現況(README 已註明),不改。可行改法與代價見 `sgud/exp/experience.md`〈batch.log 位置之分析〉;方案 A(私有工作夾)須先於有 Tecplot 之機器驗證 lay 內相對資料路徑不受 cwd 影響才可實作。
- 狀態:不做(維持現況)。

### R-EXPNG-07 暫存名唯一(主控裁定,2026-11-15)

- 規則(晚於 1.0.108):三個暫存檔名一律由 wsemi `genTmpFilePath(副檔名, { fd, prefix })` 產生,不自組:cwd 之暫存 png(前綴 `_tecplot_pic_`)、cwd 之暫存巨集(`_tecplot_export_`)、`fpOut` 同資料夾之暫存複本(`_tecplot_out_`),檔名為 `<前綴><行程編號>.<8 碼英數>.<副檔名>`;三者各自取名、互不相同。同一行程與跨行程(同 cwd)同時呼叫皆不相撞。`batch.log` 於並發時仍共用,「本次是否寫入」之啟發式(R-EXPNG-04)維持,README 已註明。
- 盤點:`rg -n "genTmpFilePath\(" src/execExportPng.mjs` 應 3 處,前綴各異,已套 3/3;`rg -n "now2strp|genID" src` 應 0 處。
- 狀態:已套。跨行程以行程編號與隨機碼保證,未另起行程測;同一行程並發以測試證明。
- 殘餘:唯一性為機率保證(無排他建立與撞名重試);`fpOut` 恰等於本次暫存路徑(須預測隨機碼)不處理;檔名於副檔名之前含點,真正之 Tecplot 是否接受未驗(巨集內以單引號括住完整路徑)。
- 測試:「三個暫存檔之名稱…」(前綴、行程編號與隨機碼、互不相同、所在資料夾、成功後皆已清除);「同一cwd同時執行多個execExportPng(同資料夾不同fpOut、不同寬)時,各自產出正確寬度且互不覆蓋」——替身以 `FAKE_TEC_BARRIER`(登記數達 3 才讀巨集、寫 png)使 3 個呼叫確定重疊,並以 `mock.timers`(`node:test`)凍結 `Date` 使秒級時間戳必相同,不靠時序;修前 5/5 紅、修後 10/10 綠。

### R-EXPNG-08 全部輸入於建立暫存檔與執行 Tecplot 之前檢測(晚於 1.0.107)

- 規則:依序檢測 ①`fpLay`、`fpOut` 之格式(`chkPath` 之 `nonBlank`)②`fpOut` 須指向檔案(既存資料夾、以 `/` 或 `\` 結尾者 `invalid fpOut: must be a file path`)③`fpOut` 之 Windows 名稱(R-WT-09)④`fpLay` 之檔案存在(R-LAY-03)⑤兩者不得為同一檔(R-EXPNG-09)⑥`opt` ⑦工作目錄(R-EXPNG-09);任一無效即 throw,不產生任何檔案、不動既有檔,訊息只帶參數名與種類。
- `opt` 以 wsemi `getOptReader` 讀取(dspec K2、K3):`head`(非空字串)、`widthPic`(至少 1 之整數)、`timeoutMs` 給了而無效者取預設,`opt.debug` 為 `true` 時提示(不含輸入值);未宣告之鍵同此。**`fpExe` 為例外,採嚴格**:它決定執行哪支程式,給了而無效者 throw(`invalid opt.fpExe: must be …`、檔案不存在為 `must be an existing file`),不退回預設而執行別支程式。檔案是否存在依連結所指判定(`fsIsFile` 之 `followLink: true`,同 `_chkFpIn.mjs`;晚於 1.0.108)。未給(`rd.status('fpExe')` 為 `absent`,含 `undefined`、`null`)而預設位置沒有執行檔者,訊息為 `no Tecplot executable at the default location: give its location in opt.fpExe`(晚於 1.0.108):呼叫端未給值,不報為 `opt.fpExe` 無效。
- 盤點:`rg -n "= rd\(|= rd\.|getOptReader\(" src/execExportPng.mjs` 應 5 處(讀取器 1、四鍵各 1),`rg -n "opt\.[a-zA-Z]+|get\(opt" src/execExportPng.mjs` 於註解與訊息以外 0 處;`rg -n "known:" src/execExportPng.mjs` 之四鍵與讀取之四鍵相同。
- 狀態:已套。
- 測試:「fpLay或fpOut非有效路徑字串時…」「fpOut為既有資料夾、或以分隔符結尾時…」「opt.fpExe決定執行哪支程式…」(未給、`undefined`、`null` 與明確給預設位置之訊息不同)「opt.fpExe為指向執行檔之連結時照常執行…」(檔案連結須有權限才能建立,以真實目錄連結之狀態代替其 `lstat` 結果)「opt.widthPic…」「巨集之內容…」「opt.debug為true時…」。

### R-EXPNG-09 不得以輸出取代來源 lay;工作目錄須能寫入巨集(晚於 1.0.107)

- 規則:`fpOut` 與 `fpLay` 為同一檔(同路徑、大小寫不同、相對路徑、經目錄連結)者,以 wsemi `fsIsSameFile` 判定並於執行 Tecplot 之前 throw `invalid fpOut: must not be the same file as fpLay`;不以字串比較路徑。暫存 png 之絕對路徑以單引號括住寫入巨集,故工作目錄之絕對路徑含單引號或控制字元者,於建立暫存檔之前 throw `invalid working directory: must not contain a single quote or control characters`(不跳脫:Tecplot 巨集之跳脫規則本機無法驗證;訊息不含路徑)。
- 殘餘:`fsIsSameFile` 無法判定者(檔案系統不提供可用之識別)視為不同檔,照常執行;給 `whenUnknown: true` 會使此類檔案系統上之合法輸出全部被拒,故不給。
- 盤點:`rg -n "fsIsSameFile\(|RE_BAD_CWD" src/execExportPng.mjs`;判準:兩者之使用處皆位於 `writeFileSync(fpTempMcr` 之前。
- 狀態:已套。
- 測試:「fpOut與fpLay為同一檔…」(5 種寫法、兩方向,附對照)「工作目錄之路徑含單引號時…」(以子行程之 cwd 驗,附含空白、括號、中文之對照;控制字元於 Windows 無法作為資料夾名,未測)。

### R-EXPNG-10 opt.timeoutMs:到期即結束 Tecplot 與其子行程(晚於 1.0.107)

- 規則:`opt.timeoutMs`(毫秒,1 至 2147483647 之整數,數字字串亦可)沿用 wsemi `execProcess` 之 `opt.timeout`;未給、`null` 或無效者不限時間(同舊版)。到期即結束所起之程式連同其子行程,清除 cwd 暫存檔後 throw `Error('Tecplot did not finish within opt.timeoutMs')`,其 `code` 為 `ETIMEDOUT`,既有 `fpOut` 不動。是否逾時以 `execProcess` 之 `onTrace` 事件(`settle` 之 `reason`)判定,不比對其錯誤字串;期限內之其他失敗照原樣 reject(R-EXPNG-02)。
- 盤點:`rg -n "timeoutMs|bTimeout" src/execExportPng.mjs`;`rg -n "execProcess\(" src` 應 1 處且帶 `timeout`。
- 狀態:已套;以替身驗證,未以真正之 Tecplot 驗。
- 測試:「opt.timeoutMs到期時結束Tecplot與其子行程…」(時限以假時鐘推進至前 1 毫秒與到期,行程、鎖檔皆真實)「未給opt.timeoutMs或給了無效值時不限時間」(10 種值)「opt.timeoutMs以真實計時器到期…」(上下界、期限內之成功與失敗)。
