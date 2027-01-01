# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

## 取代既有檔與路徑定案(pm2096,2027-01-01)

- **「先刪舊檔、再改名」之失敗代價是舊檔**:保留新圖並在訊息寫明路徑只是補救;以改名直接取代即無此時段。改寫時不可只換成「允許取代」之選項:Windows 上舊檔為唯讀、或被他程式以允許刪除之方式開著時,`unlink` 做得到而 `rename` 取代回 EPERM,原可覆寫者會變成失敗。須另開「移開→就位→刪除」之退路,並以這兩種舊檔各留一案。
- **檢測與執行之尋找規則不同**:`fsIsFile('tool.exe')` 依工作目錄,啟動程式時只給檔名者可能不查工作目錄(Windows 之 `NoDefaultCurrentDirectoryInExePath`、Linux 之 `PATH`)。「檢測過的那個檔」須轉為絕對路徑才是「執行的那個檔」。平時不會出現,要設該環境變數才重現得出。
- **競爭案之觸發點會隨檢測前移而失準**:以「第一次查詢 fpOut 之狀態」觸發者,於入口增加檢測之後即改在執行 Tecplot 之前觸發,測試照綠而已不是原本要測之時點。觸發條件須含「已進入該步驟」之證據(此處為暫存複本已存在)。
- **子行程案之耗時以載入模組為主**:主機忙時 `import` 一次需 1 至 5 秒;此類案只留不可省之組合,工具只載入所需之模組。

## 分段寫出與等候(rl1983,2026-12-31)

- **把同步寫出改為等候寫出時,會多出一個讓出事件圈之空檔**:原本檢測與寫出於同一輪完成,呼叫端無從插入;改為 `await` 之後,呼叫端可於其間改動輸入,未經檢測之值即寫入檔案.第一次等候之前先把數值複製成 `Float64Array`(每節點 40 位元組)即可,比保留整份待寫文字省.
- **記憶體之大宗是待寫佇列之紀錄,不是文字本身**:逐行 `write` 時每行各留一筆紀錄;100 萬節點之文字 41.7 MB,增量達 456 MB.併成約 1 MB 一段後,即使另存副本仍降為 179 MB,耗時亦由 3.5 秒降為 1.2 秒.
- **注入「第 n 次 `write` 失敗」之測試,於改為分段後會因整份一次寫完而從未注入**:夾具須放大到超過 n 段,且斷言注入確實發生.
- **待寫量有無上限以極慢之替身證明**:串流之 `_write` 延後才執行,量 `writableLength` 之最大值;改回逐行寫入或不等候者,該值即為整份輸出.
- **測「呼叫後之改動不寫入檔案」須含第二個網格**:只有一個網格時,第一次等候之前必已複製完,「輪到各網格才複製」之寫法亦全綠;第二個網格於等候之後才輪到,才分得出兩者.
- **測「先於開暫存檔」**:計 `createWriteStream` 之呼叫次數為 0;只驗「最後有拒絕、沒有殘檔」分不出「先寫完整份才拒絕」.

## 外部審查四件之修正(mt1814,2026-12-30)

- **成敗不可由錯誤值推得**:`let err = null; try {…} catch (e) { err = e }; if (err !== null)` 於 `e` 為 `null`、`undefined` 時判為成功。使用端資料之存取器、注入之串流皆可拋任何值。改以布林旗標記錄;測試以 `null`、`undefined`、`0`、`''`、`false`、`NaN`、Error 七種值各跑一次,且斷言「reject 之值就是所拋之值」。
- **wsemi `isearr` 對只有一個無效元素之陣列回 false**(`[null]`、`[{}]`、`['']`),與多元素時不同;要「非空陣列」就用 `Array.isArray` 加長度,元素另驗。
- **以拿掉檢查驗測試時,「存活」可能是下一層也擋得住**:`convertLay` 拿掉保留名檢查後仍全綠,因 `fsWriteTextAtomic` 以相同訊息拒絕;差別在「先於讀取來源 lay」,故該案之來源 lay 改為無法解析者,順序一變訊息即不同。
- **測「逾時」不等真實時間**:`node:test` 之 `mock.timers` 只換 `setTimeout`,推進到期前 1 毫秒斷言未結束、再推 1 毫秒斷言已拒絕;行程與檔案皆真實,等候條件用事先存下之真實 `setTimeout`。「行程連同子行程已結束」以兩者各自獨占之鎖檔能否開啟判定,不查行程清單。替身須有自行結束之上限與放行檔,否則測試於舊版(無時限)失敗後留下行程,並使收尾刪不掉資料夾。
- **工作目錄含特殊字元**之案以子行程之 `cwd` 驗(`test/tools/runExportPng.mjs`),不在測試行程內 `chdir` 到該夾。
- **指引文件之拆分工具要求備份夾在套件之外**,與「臨時檔只放套件內之 `tmp/`」衝突時,可自寫只搬移之腳本(字樣依該工具),再以其核對工具獨立驗證。

## writeTecplot 等之輸入檢測與寫出安全(第 916 項,2026-12-06)

- **wsemi 串流寫入器之行為**(`fsBuildWriteStreamText`,實測):`create(fp)` 即以 `'w'` 開檔(截斷既有檔),每次 `write` 附加 `'\n'`,`create` 回傳之 Promise 於結束時 resolve `undefined`、失敗時 reject 說明**字串**(非 `Error`)。故「先驗後開」必須在 `create` 之前完成;失敗不截斷既有檔只能寫暫存檔再改名(`fsRenameFileSafe(tmp, 目標, { overwrite: true })`,目標為連結時它拒收)。`bdw.end()` 回傳之 Promise 須與 `create` 之 Promise 都等到,才算串流已關閉,之後才可改名(Windows 上未關閉即改名會失敗)。
- **wsemi `isenum` 之語意**:有限數字,或十進位數字字串(`'10'`、`' 12 '`、`'1e3'` 為有效,`''`、`'-'`、`'0x10'`、`'1e400'`、`'Infinity'`、`'NP'`、`'true'` 為無效);轉換用 `Number()`(K4:檢測值即使用值)。`iseint(v, { min, max })` 吃整數字串。檢測通過後寫出一律 `Number(...)`,否則數字字串會原樣相接(`convertColumn` 之 `'10' + 0.5` 得 `'100.5'`)。
- **測「檢測先於任何副作用」**:包裝 `fs.createWriteStream` 記錄呼叫並於 `finally` 還原,斷言無效輸入下呼叫數為 0、既有目標之位元組不變、資料夾內無他檔;以「第 2 個 zone 無效」案證明前面 zone 不得已寫出。包裝須改 `fs` 預設匯出物件之屬性(wsemi 於呼叫時取用該物件之屬性,與 R-EXPNG-05 之 `injectFs` 同理)。
- **測「寫入中途失敗」**:包裝 `fs.createWriteStream`,令回傳串流之 `write` 於第 4 次呼叫時 `destroy(new Error('injected failure'))` 並回 `false`(檔案已建立、內容不完整);斷言 reject 之原因含所注入之訊息(不只斷言有 reject,否則取代暫存檔時之他故 reject 亦通過)、注入確實發生 1 次、舊目標內容不變、資料夾只剩目標、所有串流皆已關閉或銷毀;不存在之目標同樣不建立。
- **測「目標不可取代」**:①同行程內以 `fs.openSync(fp, O_RDONLY | 0x10000000)`(libuv 之 `UV_FS_O_EXLOCK`,Windows 獨占開檔)持有目標,先以 `renameSync` 探測獨占確實使改名失敗(探測只改名一次;未被擋則改回原名後 `this.skip()`,不使案因環境差異誤紅,也不留下被改名之檔),僅 Windows 跑;②目標為 junction(`fs.symlinkSync(資料夾, fp, 'junction')` 不需系統管理員權限,符號連結則 EPERM),測完先 `fs.rmSync(fp)` 拆連結再由 `after` 遞迴刪除夾具;斷言 reject、舊內容不變、連結與其目標不動、無 `.tmp`。
- **現狀指紋之取得**:對修前版跑「合法輸入」案,預期位元組取自真實樣本 `_mesh/cv2tecplot.dat` 之對應行(樣本最小子集),不取修前版之輸出;修前版與修後版皆綠才算特徵化完成(對修前版 62 案中 22 綠,含合法輸入各案與未變之既有訊息案),之後才改 `src`。無效輸入案於修前版之紅,逐案核對紅之原因為預期者(修前先開串流再驗、截斷、接受 `null`、字串相接),不是測試本身寫錯。
- **全樣本案**(`test/api-fullSample.test.mjs`):411 MB 之 `_mesh/mesh.json` 解析約 2.6 秒、堆積約 1 GB,`writeTecplot` 約 12 秒、輸出 140240246 位元組逐位等於 `_mesh/cv2tecplot.dat`;比對用分塊讀兩檔,不整檔讀入。`_mesh/` 不入版控,無檔時 `this.skip()` 並印原因,故在發布包或乾淨複本中此案為 pending。
- **L3 對拍工具**:雜湊整個輸出樹(檔名清單加每檔內容),先以「多寫一檔、少寫一檔、改一個數字」三種變異驗工具本身;隨機合法輸入含 `-0`、`5e-324`、`1.7976931348623157e308`、`2 ** 53`、混合之 mat/type 浮點與整數、含多餘鍵之 node、1~3 個 mne 之物件與陣列兩種形式。`_mesh/cv2tecplot.lay` 不能當 `convertLay` 之來源(`parseViewData` 於 RANGEMIN 前遇 `SHOWAXIS` 行而拋 `invalid XDETAIL_RANGEMIN[]`,新舊版皆然,屬盤查 MT1),改以範本填入 19 鍵與 fn 之 lay 為來源,此時 slice 之輸出應逐位等於來源 lay(範本導出之 oracle,不取另一套手寫算式)。
- **CRLF**:`src/WMeshTecplot.mjs`、`src/convertColumn.mjs`、`README.md` 為 CRLF,`src/convertLay.mjs` 與新測試檔為 LF;Edit 工具改 CRLF 檔時保留 CRLF(以 `file` 回驗),不要把多行 `old_string` 之換行寫成 LF 以外之形式。
- **外審後補強之三處**(外審者讀碼與測試所指,各以變異驗證其測試有鑑別力):①寫入階段(`bdw.write`、`core`)原不在 try 內,同步例外(如串流已銷毀後 `write` 同步拋錯,或存取子拋錯)會跳過 `bdw.end()` 與刪暫存檔而殘留半份暫存檔與開著之串流;現包 try/catch,走與 I/O 失敗同一條清理路徑,測試以「令串流 `write` 第 4 次同步拋錯」注入。②檢測與寫出各自讀一次屬性時,有 getter 之輸入可在兩次之間改變(檢測過之值非寫出之值);現 `chkMne` 回傳檢測過之 `{ name, nodes, eles }`,寫出階段只用它(不快照 400 萬節點之內容,V11「只讀一次」依其範圍適用於選項鍵而非資料列,但各 mne 之 name、nodes、eles 三個屬性仍只讀一次),測試以 getter 計數。③「失敗後可再寫同一目標」原只涵蓋驗證失敗(開檔前),補上 I/O 失敗(串流中途銷毀)後再寫並比對位元組。另 README 曾把檢測順序寫反(實為 mnes、fpOut、各 mne),以「fpOut 與 mne 皆無效」案固定順序;`ele.nodes` 原以 `join` 偶然可寫出型別化陣列,現只收一般陣列(README〈Breaking changes〉已載,測試釘住)。
- **`name` 引號之取捨**:本機無 Tecplot、不連網,Tecplot 文字之跳脫規則無法驗證,錯誤之跳脫會悄悄寫出與使用者所給不同之標題,故拒收。若日後在有 Tecplot 之機器驗證出跳脫規則(`\"`、`\\`),可改為跳脫並放寬規則,屆時同步改 R-WT-04 與 README 〈Breaking changes〉。

## execExportPng(Gitea #148,2026-11-15)

### 本機無 Tecplot 時,如何實跑 execExportPng 之測試

- `execExportPng` 經 wsemi `execProcess` 以 `spawn`(`shell:false`)啟動 `fpExe -b <lay> -p <mcr>`,故替身必須是可直接 spawn 之原生執行檔,且能吃 `-b` 開頭之引數。實測(2026-11-15,本機 Node 24):
  - `node -b x -p y` 回 `bad option: -b`(離開碼 9),node 不能當替身。
  - `spawnSync('x.cmd', [...], { shell: false })` 回 `EINVAL`(Node 對 `.cmd/.bat` 之安全限制),不能用。
  - Git for Windows 之 `bash.exe -b <lay> -p <mcr>` 可把 lay 當腳本跑(實測輸出 `args: -p b`),但依賴 Git 安裝位置,且 `where bash` 可能先命中 WSL 之 `System32\bash.exe`,不採。
  - **採用**:以本機 .NET Framework 之 `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` 編譯約 60 行 C# 小程式(`test/tools/fakeTecplot.mjs`,編譯約 1 秒;csc 為 C# 5,不可用字串內插)。不下載任何執行檔;非 Windows 或無 csc 時該組略過。
- 替身依環境變數 `FAKE_TEC_MODE` 變行為,環境變數於呼叫 `execExportPng` 前設於 `process.env`(spawn 預設繼承 `process.env`),測完還原。替身寫之 png 僅含 33 位元組檔頭(IHDR 之寬為巨集之 `IMAGEWIDTH`),測試只讀 `readUInt32BE(16)`。
- 「舊圖被其他程式鎖住」:node 以 `FILE_SHARE_DELETE` 開檔,自己鎖不住自己(實測:`fs.openSync` 開著之檔可被 `unlinkSync` 刪除;設唯讀屬性 `chmod 0o444` 之檔亦可被 `unlinkSync` 刪除)。須另起一個行程以 `FileShare.None` 開檔(替身之 `hold` 模式),以其 stdout 之 `locked` 事件同步、以停止旗標檔收尾。
- mocha `--parallel` 之 worker 為子行程,測試內可 `process.chdir`(`execExportPng` 之暫存巨集、暫存 png、Tecplot 之 `batch.log` 皆相對於 cwd);每案使用獨立 cwd 資料夾,`afterEach` 與 `after` 皆還原 cwd。

### 以 fs 層故障注入製造「真實環境難以穩定造出」之系統呼叫失敗

「刪舊檔成功而改名失敗」「複製到一半留下殘檔」「跨磁碟(EXDEV)」在單一磁碟、單執行緒之同步區段內無法以真實環境穩定造出(目的檔之刪除與改名之間於同步區段內無處可插入動作;鎖檔〔FileShare.None〕只能擋住刪除,使步驟 2 失敗,擋不了「刪除成功之後」之改名;至於他行程以允許刪除之共用模式持有時,刪除後名稱是否立即可再用,實測僅確認 node 自己開著之檔可被 `unlink` 且其後 `existsSync` 為 false,對 Windows 刪檔語意之其餘推論未驗證)。可行作法:測試暫時改寫 `fs.copyFileSync`、`fs.renameSync`——wsemi 之 `fsCopyFile`/`fsRenameFile` 與本函數皆以同一個 `fs` 預設匯出物件於呼叫時取用屬性,故改寫有效;包裝函數只對符合條件之呼叫(目的檔名前綴 `_tecplot_out_`、或新舊路徑不同資料夾)拋錯,其餘委派原函數,`finally` 還原。整條路徑(`execExportPng` → `moveToOut` → wsemi → `fs`)仍為真實,只有最末端系統呼叫之結果被改變;mocha `--parallel` 之 worker 為獨立行程,不影響他檔。`opt.after` 為真時先真實執行再拋錯,用於模擬「複製到一半失敗而留下殘檔」。

### 競爭之模擬:以真實檔案操作,不以替身謊報狀態查詢(2026-11-29,wsemi 1.9.86 連動之跟跑測試轉紅)

- 事件:原案令 `fs.lstatSync(fpOut)` 拋 ENOENT,期望「步驟 2 判斷遭競爭仍以搬移前綴 throw」。wsemi 1.9.86 統一 fs 判定語意(R-FS-ENTRY-01:`fsExists` 以 `lstat` 判定、`fsIsFile` 只認一般檔案本身)後,該案 `Missing expected rejection`。
- 成因(以 `fs.statSync/lstatSync/renameSync` 包裝逐呼叫記錄實證):1.9.85 之 `fsIsFile` 為 `stat`(成功)→ `lstat`(謊報 ENOENT 而拋),`isFileSafe` 攔下回 false;其後 `fsRenameFile` 之目的存在檢查走 `stat`,不受謊報影響而判存在,回 error,故 throw。1.9.86 之 `fsIsFile` 只 `lstat`(ENOENT 回 false,不拋),`fsRenameFile` 之目的存在檢查亦改走 `lstat`,同一個謊報把「目的是否存在」也騙成不存在,`renameSync` 於 Windows 取代既有檔而成功,無 reject。**產品無回歸**:謊報狀態之替身耦合於 wsemi 內部「哪個函數用 stat 或 lstat、查幾次」。
- 作法:①真實競爭以測試內 `raceFs` 製造——於指定 fs 呼叫之前或後執行一次**真實**檔案操作,不改變任何呼叫之結果;「第一次對 fpOut 之狀態查詢」之觸發點同時列 `statSync` 與 `lstatSync`,故不論 wsemi 用哪一個皆於查詢回報「是檔案」之後才移走;②「判斷本身失敗」用 `injectFs` 令 `lstatSync` 回 EPERM(非「不存在」、`stat` 可取得),兩版 wsemi 之結果同為「不存在以外之錯誤」,`isFileSafe` 之 try/catch 守護的是此形(1.9.86 下 ENOENT 已不會拋);③斷言只取各版皆成立之契約(不外洩無前綴原始錯誤、不殘留暫存複本、舊檔不動或新圖就位),不釘 wsemi 之內部處置。
- 鏡像驗兩版 wsemi:`npm pack wsemi@<舊版>` 解到 `./tmp/<案名>/m<版>/node_modules/wsemi`,把 `src`、`test`、`package.json` 複製成鏡像根(不建目錄連結,其餘相依由上層 `node_modules` 解析),以鏡像根為工作目錄跑 mocha;先以 `import.meta.resolve('wsemi/src/…')` 驗證解析到鏡像內之版本。被改檔為 CRLF 時變異腳本之錨點須依實際換行組(`src/execExportPng.mjs` 為 CRLF、測試檔為 LF)。
- 符號連結:本機無建立權限(`symlink` 回 EPERM),連結類情境只能依原始碼推演:1.9.86 起懸空連結亦視為「目的已存在」,步驟 3 throw(R-EXPNG-01〈未涵蓋〉)。

### 並發測試

`Promise.all` 同時呼叫 3 次(同 cwd、同資料夾、不同 fpOut 與不同寬)即可重現秒級時間戳撞名(三個呼叫於同一同步時段內寫巨集並啟動替身,後寫者之巨集覆蓋前者,替身讀到同一寬度)。第一版測試修前 5/5 紅,但外審指出不是確定性(三次 spawn 可能跨秒界、替身可能於下一個替身寫巨集前已讀完而偶然通過);改為:替身以 `FAKE_TEC_BARRIER`(資料夾)與 `FAKE_TEC_BARRIER_N` 於登記數達 N 才讀巨集、寫 png,使 N 個呼叫確定同時存活;以 `node:test` 之 `mock.timers.enable({ apis: ['Date'], now })` 凍結 `Date`(wsemi `now2strp` 之 dayjs 取用 `new Date()`),使秒級時間戳必相同;結束 `mock.timers.reset()`。替身寫 `batch.log` 須吞 IOException(同 cwd 並發時兩個替身會同時寫此檔,與實際 Tecplot 相同共用),否則替身因寫檔衝突離開碼非 0 而使測試假紅。

### 修前紅之取得(不 stash、不 checkout)

`git archive HEAD src/execExportPng.mjs | tar -x -C ./tmp/<案名>/pre`,連同新測試與 `test/tools` 複製到同一目錄樹,於 repo 根以 `npx mocha --no-parallel tmp/<案名>/pre/test/<檔>` 跑(`./tmp` 位於 repo 內,`node_modules` 由上層解析,不需目錄連結)。變異驗證同法:複製修後原始碼到 `./tmp/<案名>/m1` 等,以 Edit 改一處後跑。

### 設計取捨

- 覆寫之移檔(歷程;現行為不先刪除舊檔,見 R-EXPNG-01):第一版(tec148)採「先刪舊檔、再用 wsemi `fsRenameFile` 改名」,缺點是 `fsRenameFile` 以 `renameSync` 改名而 Windows 跨磁碟必失敗,失敗時舊檔已先被刪(修前為靜默不產出,第一版變成先刪舊檔再失敗)。主控裁定(tec148b)改為三步:①`fsCopyFile` 複製到 fpOut 同資料夾之暫存複本 `_tecplot_out_<id>.png`(上層資料夾不存在時 `fsCopyFile` 自動建立);②fpOut 為檔案則刪除;③同資料夾內 `fsRenameFile` 暫存複本 → fpOut。失敗處置:①②失敗舊檔不動並清暫存複本;③失敗而舊檔已刪者保留暫存複本(新圖)並把路徑寫進訊息,未刪者清除複本。保留 wsemi 之公開介面,不以 `fs.renameSync` 繞過其不覆寫設計。暫存複本不可與 cwd 暫存 png 同名(fpOut 位於 cwd 時會相撞),故前綴用 `_tecplot_out_`。
- 刪舊檔失敗(被鎖住)時舊檔內容不變,已有測試。
- `batch.log` 「是否本次所寫」以前後 `mtimeMs` 與 `size` 判斷,比建議檔草案(僅 mtime)多防同毫秒覆寫但大小不同之情形。無法排除:同毫秒且同大小之覆寫(只影響訊息);Tecplot 若以附加方式寫入則舊 `Err` 行會一併附入(無 Tecplot,未驗證)。
- `try/finally` 使 `execProcess` reject(Tecplot 啟動失敗、離開碼非 0)時亦清暫存巨集;reject 值(字串)原樣向外傳,不改包成 Error,以免改變既有呼叫端之判斷。

### batch.log 位置之分析(R-EXPNG-06,供主控裁定,未實作)

現況:Tecplot 批次模式把 `batch.log` 寫於 spawn 時之 cwd,成功時亦寫。可行改法:

| 方案 | 作法 | 好處 | 代價與風險 |
|---|---|---|---|
| A 私有工作夾 | 呼叫 `execProcess(prog, args, { cwd: <私有夾> })`(wsemi `execProcess` 已支援 `opt.cwd`),結束後讀該夾之 `batch.log` 並整夾刪除 | 呼叫端 cwd 不再留 `batch.log`;可確定為本次所寫,免去 mtime/size 啟發式與附加寫入之疑慮 | 改變 Tecplot 之 cwd:若 lay 內相對路徑(資料檔)以 cwd 解析則既有呼叫端會壞(無 Tecplot 無法驗證;建議檔之真機測試把 lay 與資料檔放在 cwd 以外之夾,僅能間接顯示以 lay 位置解析,但空畫面亦可能匯出 png,證據不足);多一個夾之建立與清除(需 finally 清除);暫存巨集與暫存 png 是否一併移入需決定;對「不得改變」之 `opt`/`fpOut` 行為無影響但屬行為變更,須真機驗證後才可上 |
| B 成功後清除自建之 batch.log | 執行前不存在、執行後存在者,讀完 `Err` 行後刪除 | 改動小;根目錄不留檔 | 隱藏 Tecplot 之診斷輸出(成功時之警告亦消失);同 cwd 並發之他行程剛建立之 `batch.log` 可能被誤刪;只解決「新建」不解決「已存在被覆寫」 |
| C 維持現況 | README 已註明 `batch.log` 寫於 cwd | 零風險 | 呼叫端須自行以 cwd 管理(例如先 `process.chdir` 至專用夾) |

建議:先採 C(已於 README 註明);要根治再採 A,但須在有 Tecplot 之機器先驗證「lay 內相對資料檔不受 cwd 影響」後才實作。
