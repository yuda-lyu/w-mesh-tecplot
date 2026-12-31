# 狀態(現況)

本檔只記現況(各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證),不寫過程(過程見 `sgud/exp/experience.md`)。接續工作先讀本檔。

最近更新:2026-12-31(寫出之等候,見〈五〉)。

## 一、功能現況

| 功能 | 檔 | 現況 | 規則帳本 | 測試 |
|---|---|---|---|---|
| 讀取 Tecplot ASCII 檔 | `src/WMeshTecplot.mjs`(readTecplot) | 空殼:一律 reject `Error('readTecplot is not implemented')`(2026-12-06 起;原為印訊息並 resolve `null`) | R-WT-07 | `test/read.test.mjs`(3 案) |
| 輸出 Tecplot ASCII 檔 | `src/WMeshTecplot.mjs`(writeTecplot) | 2026-12-06 起:全部檢測(mnes、fpOut、各 mne 之 name/nodes/eles/節點數字/元素節點編號)先於開檔,訊息一律為 `invalid <名稱>: must be …`、帶索引且不回顯值(晚於 1.0.107 起含原四則不帶索引者),檢測順序為 mnes、fpOut、各 mne;寫入階段拋出或拒絕任何值(含 `null`、`undefined`)皆視為失敗(晚於 1.0.107);寫入暫存檔、關閉後改名取代目標,失敗(含寫入階段之同步例外)不截斷既有檔、不留半檔、串流必結束;`ele.nodes` 只收一般陣列(型別化陣列拒收);合法輸入之輸出逐位不變(全樣本 140240246 位元組驗證) ;已配合 wsemi 1.9.128(晚於 1.0.104,須與該版 wsemi 同一次升級):I/O 失敗 reject 帶 `code` 之 Error,Windows 不接受之檔名於寫暫存檔之前拒收(wsemi 1.9.129 起之 `chkPath` `winName`);晚於 1.0.108:文字每滿約 1 MB 寫一次並等其寫出才續,寫出之內容為呼叫當下之資料;目標為連結或資料夾者於開暫存檔前拒收;改名失敗一律拋 `Error` | R-WT-01~09 | `test/write.test.mjs`(59 案)、`test/api-fullSample.test.mjs`(1 案,須 `_mesh`) |
| 柱狀元素轉 brick 節點與元素 | `src/convertColumn.mjs` | 2026-12-06 起:`x/y/z/dx/dy/dz` 以 `isenum` 檢測並 `Number()` 轉換後運算(數字字串不再相接),無效 throw 帶索引;合法數字輸入結果不變;空陣列之結果不能直接寫出 | R-COL-01 | `test/unit-convertColumn.test.mjs`(16 案) |
| lay 套範本另存展示用 lay | `src/convertLay.mjs`、`src/parseViewData.mjs`、`src/_chkFpIn.mjs`、`src/parseSliceData.mjs`、`src/_tecplot_simple_*.lay.tmp` | convertLay:2026-12-06 起 slice 型保留範本縮排、空行、CRLF(改用 `split`);mesh、hole 不變;晚於 1.0.107 起:四個參數先檢測才讀寫,輸出整檔取代(失敗時既有檔不變),來源有而範本無對應處之切片設定亦列入提醒,`fnInDat` 含引號或控制字元者拒收。`parseViewData`:19 鍵須為有效十進位數字,訊息不回顯值;兩個解析函數先檢測檔案位置。晚於 1.0.108:切片座標與中間切片數無效者拒絕並指出設定名稱,`fpOutLay` 之上層資料夾先於來源 lay 檢測 | R-LAY-01~03 | `test/unit-convertLay.test.mjs`(31 案,其中檔案連結 1 案無建立權限時略過) |
| lay 輸出 png(呼叫 Tecplot 批次模式) | `src/execExportPng.mjs` | #148 已修:移至 fpOut 分三步(複製到 fpOut 同資料夾之暫存複本→fpOut 為檔案則刪除→同資料夾內改名),可跨磁碟;步驟 1、2 失敗時舊 fpOut 不動,步驟 3 失敗而舊檔已刪時保留暫存複本並於訊息寫明路徑;失敗訊息附本次 `batch.log` 之 `Err` 行;所有離開路徑清除 cwd 暫存巨集與暫存 png;暫存名含隨機碼,同 cwd 並發不相撞。主入口(`WMeshTecplot`)未匯出此函數,使用端自 `w-mesh-tecplot/src/execExportPng.mjs` 引用;訊息內之原因以 `getErrorMessage` 取文字,Windows 不接受之 fpOut 名稱於執行 Tecplot 之前拒收而舊檔不動(晚於 1.0.104,須與 wsemi 1.9.128 同一次升級);晚於 1.0.107 起:全部輸入於執行 Tecplot 之前檢測(`fpLay`、`fpOut` 不得為同一檔、`fpOut` 不得為資料夾、工作目錄不得含單引號或控制字元、`opt.fpExe` 給了而無效者拒絕),新增 `opt.timeoutMs`、`opt.debug`、`opt.funLog`;晚於 1.0.108:未給 `opt.fpExe` 而預設位置沒有執行檔者另有訊息,`opt.fpExe` 可為連結,三個暫存檔名由 wsemi `genTmpFilePath` 產生 | R-EXPNG-01~10、R-WT-09 | `test/api-execExportPng.test.mjs`(替身 37 案本機實跑;真機 3 案須 Tecplot,無則略過) |

## 二、execExportPng 之驗證現況

- 替身 20 案(本機以 csc.exe 編譯替代執行檔,實呼 execExportPng,不替身其內部接縫;系統呼叫失敗以 Node fs 層故障注入製造並斷言注入命中,見 R-EXPNG-05):本輪新增 8 案(步驟 1 複製失敗含殘檔、上層為檔案、步驟 3 失敗保留新圖、步驟 3 失敗不保留、步驟 2 判斷時 lstat 競爭、暫存複本無法清除、模擬跨磁碟、同 cwd 並發),對本輪起點版本 7 紅(上層為檔案一案為護欄,本就綠)、修後 20 綠;對修後原始碼之 8 種變異(去掉保留暫存複本、去掉唯一碼、去掉複製殘檔清除、去掉步驟 2 失敗之複本清除、無條件保留複本、步驟 3 改回由 cwd 暫存 png 改名、`isFileSafe` 改回 `fsIsFile`、`rmCopy` 不回報)與前輪 6 種變異(去掉「本次是否寫入」判斷、去掉刪舊檔、忽略改名錯誤、去掉 `fpLay` 絕對化、`moveToOut` 改用未固定之 `fpOut`、去掉 size 比較)皆使至少 1 案轉紅。
- 並發案穩定度(替身以 barrier 使 3 個呼叫確定重疊、凍結 `Date` 使秒級時間戳必相同):修後 10/10 綠;本輪起點版本 0/5 綠、去掉唯一碼之變異 0/5 綠。
- wsemi 1.9.86 連動(2026-11-29):原「步驟 2 判斷時 lstat 競爭」案(令 `fs.lstatSync(fpOut)` 謊報 ENOENT)於 1.9.86 轉紅(`Missing expected rejection`),1.9.85 綠;成因為測試耦合 wsemi 內部之 stat/lstat 呼叫順序(1.9.86 起 `fsIsFile` 與 `fsRenameFile` 之目的存在檢查皆只走 `lstat`,謊報一併騙過),產品無回歸,`src` 僅改 `isFileSafe` 註解。該案以 4 案取代(真實移除、判斷後刪除前移走、換成資料夾、`lstat` 回 EPERM),替身案 20 → 23,於 wsemi 1.9.85 與 1.9.86 皆 23 綠(見 R-EXPNG-05、`sgud/exp/experience.md`〈競爭之模擬〉)。符號連結類情境本機無建立權限(EPERM),僅依原始碼推演:1.9.86 起 `fpOut` 為懸空連結時步驟 3 throw(1.9.85 為取代連結),見 R-EXPNG-01〈未涵蓋〉。
- 真機 3 案(`W_MESH_TECPLOT_EXE` 指定或預設安裝路徑存在才跑):**未在有 Tecplot 之機器實跑過本庫版本**;其夾具(範本佔位符 19 項加 `fn`)已靜態核對、並以替身執行檔跑過前 2 案之夾具產生與流程。第 3 案(`TEC_360_2013R1` 指向空資料夾)只能真機驗。發布後由主控於 Gitea 請提出端以 Tecplot 實跑。
- 全套(2026-11-15):`npm test` 22 passing、3 pending(替身 20 案 + 既有 read/write 占位 2 案;3 pending 為上述真機案)。

## 三、第 916 項(2026-12-06)之驗證現況

- 先紅後綠:新測試 65 案(不含全樣本案)對修前 `src` 之複本跑 23 綠 42 紅(紅者皆為預期之原因:修前先開串流再驗、截斷既有檔、接受 `null`、字串相接等),對修後 65 綠。外審後補之兩項行為(寫入階段同步例外之清理、檢測值只讀一次)各以一個變異驗證其測試有鑑別力:去掉 try/catch 後只有「同步拋錯」一案轉紅,寫出階段改為再讀 `nodes` 後只有「只讀一次」一案轉紅。
- 全套(`npm test`,平行):89 passing、3 pending(同〈二〉之真機 3 案)、0 failing;其中全樣本案 1 案約 16~29 秒(隨負載)。
- 合法輸入逐位不變:全樣本(`_mesh/mesh.json`:4021962 節點、667786 元素)經修前與修後之 `writeTecplot` 輸出皆與 `_mesh/cv2tecplot.dat`(140240246 位元組)逐位相同;L3 對拍(`tmp` 腳本,結案已清)雜湊整個輸出樹並先以三種變異驗工具:`writeTecplot` 隨機合法輸入 400 筆(861683 位元組)輸出樹相同、`convertColumn` 400 筆 0 差異、`convertLay` 之 mesh、hole 逐位相同、slice 僅縮排與空行與換行不同(正規化後相同)。
- 未驗證:Tecplot 是否接受舊版失去縮排之 slice lay、Tecplot 文字之引號跳脫規則(本機無 Tecplot,故 `name` 含引號者拒收而非跳脫,見 R-WT-04)、`_mesh/cv2tecplot.lay` 不能當 `convertLay` 之來源(其 XDETAIL 區塊於 RANGEMIN 前有 `SHOWAXIS` 行,`parseViewData` 判為缺少而拋錯,見 R-LAY-03〈已知落差〉)。

## 四、已知缺口與待辦

- 定案(2026-12-30,維持現況):①`name` 含反斜線者一律拒收,不只拒結尾者;②`name` 缺漏即拒收,不補預設(w-mesh-vtk 補序號,係因其名稱另用於檔名);③寫入串流之「暫存檔再改名」由本套件以 wsemi `genTmpFilePath`、`fsBuildWriteStreamText`、`fsRenameFileSafe` 組成,不另請 wsemi 提供。
- 節點之 `x`、`y`、`z`、`mat`、`type` 與元素之節點編號於檢測與複製各讀一次(兩者皆於呼叫之同一輪內完成;V11「讀取一次」依其範圍適用於選項鍵,各 mne 之 `name`、`nodes`、`eles` 已只讀一次);只有存取器(getter)可使兩次讀取不同,一般資料物件不受影響。
- `convertLay`、`parseViewData`、`parseSliceData` 之來源 lay 存在而讀取失敗(如權限不足)時,為 Node 之原生錯誤(訊息含路徑)。
- `fpOut` 與 `fpLay` 是否同一檔於檔案系統不提供可用識別時無法判定,視為不同檔(R-EXPNG-09)。
- `opt.timeoutMs` 以替身驗證,未以真正之 Tecplot 驗;未給時不限時間,Tecplot 停住即一直等待。
- `writeTecplot` 寫出時另佔用數值之副本(每節點 40 位元組、每元素 64 位元組);同一目標之並行寫入未排隊(後完成者取代先完成者,無半檔);暫存檔刪除失敗時殘留不另報(R-WT-06〈殘餘〉)。
- `mat`、`type` 不限整數(Tecplot 變數為浮點);同一 ele 內重複節點編號(退化六面體)不拒收。

- `batch.log` 由 Tecplot 寫於呼叫端 cwd(成功時亦然):主控裁定維持現況(README 已註明);若日後要根治,方案 A(私有工作夾)須先於有 Tecplot 之機器驗證 lay 內相對資料路徑不受 cwd 影響,見 R-EXPNG-06。
- 並發時 `batch.log` 仍共用,「本次是否寫入」為啟發式(mtime 或 size 變動),可能誤附他次之 `Err` 行(只影響訊息);README 已註明。
- CI(Ubuntu)上替身組與真機組皆略過;替身目前僅 Windows(csc.exe)。若要於 CI 實跑,需另寫 shell 替身(spawn 可直接執行含 shebang 之腳本),本輪無 Linux 環境可驗,未做。
- Tecplot 離開碼 0 但留下空檔或不完整 png:仍視為成功並覆寫舊圖(需求未要求驗 png 完整性)。
- 跨磁碟以模擬(`renameSync` 僅同資料夾可用)驗證;真實跨磁碟本 VM 無第二磁碟,未實測。
- 步驟 2 刪舊檔成功而步驟 3 改名失敗(例如環境異常)時舊檔已失,但新圖保留於暫存複本、路徑在訊息中。
- `batch.log` 若為 Tecplot 附加寫入(而非覆寫),舊執行之 `Err` 行會一併附入訊息(未驗證,無 Tecplot)。
- 暫存名之唯一性以行程編號與隨機碼(wsemi `genTmpFilePath`,無排他建立與撞名重試)為機率保證,跨行程未另起行程測;`fpOut` 恰等於本次暫存路徑或 cwd 之 `batch.log` 之極端輸入未處理(外審提出,輸入不現實)。
- 一律先複製,於同磁碟且空間或配額不足以容納第二份 png 時,可能比修前之同磁碟直接改名多一種失敗(主控裁定之設計取捨)。

## 五、最近一輪

### 寫出之等候(2026-12-31;晚於 1.0.109)

- `writeTecplot` 每段寫入之前先等前一段寫出並讓出事件圈,串流失敗即不再組成其餘文字(R-WT-06〈分段與等候〉).輸出逐位元組不變(隨機網格 60 組).
- 新增 3 案,對改前之 `src` 皆轉紅.

### 外部審查後之修正(rl1983,2026-12-31;1.0.109)

- 已處理:未給 `opt.fpExe` 之訊息、`opt.fpExe` 可為連結、三個暫存檔名由 wsemi 產生(R-EXPNG-07、08);目標為連結或資料夾者先於開暫存檔拒收、分段寫出並等候、改名失敗一律拋 `Error`(R-WT-06);切片值之檢測(R-LAY-03)、輸出夾先於來源 lay 檢測(R-LAY-02).破壞性變更見 README〈Breaking changes〉.
- 寫出時之記憶體增量(同一份合成網格,單一行程上限 1 GB):100 萬節點、166666 元素(輸出 41.7 MB)由 456 MB 降為 179 MB,等待寫出之文字由 41.7 MB 降為 1 MB;30 萬節點由 172 MB 降為 111 MB.輸出逐位元組相同.
- 有效輸入之輸出不變:全樣本案(140240246 位元組)通過;隨機輸入 `writeTecplot` 400 組、`convertLay` 1500 組新舊版相比,只有輸出夾之檢測次序與切片無效值兩類不同.
- 全套:146 通過、0 失敗、4 略過(真機 3 案、檔案符號連結 1 案).
- 測試之鑑別力:本輪之案對改前之 `src` 有 12 案轉紅;逐項改回 13 處皆轉紅;機械變異 204 項被殺 199、等價 5(複製數值之迴圈界限與多配置之長度、最後一段之字元數下限).
- 未驗證:真機 Tecplot(暫存檔名於副檔名之前含點,是否為其接受);`opt.fpExe` 為檔案符號連結者以替代之狀態驗.
