import path from 'path'
import fs from 'fs'
import get from 'lodash-es/get.js'
import trim from 'lodash-es/trim.js'
import isestr from 'wsemi/src/isestr.mjs'
import sep from 'wsemi/src/sep.mjs'
import execProcess from 'wsemi/src/execProcess.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsIsSameFile from 'wsemi/src/fsIsSameFile.mjs'
import fsCopyFile from 'wsemi/src/fsCopyFile.mjs'
import fsRenameFile from 'wsemi/src/fsRenameFile.mjs'
import fsDeleteFile from 'wsemi/src/fsDeleteFile.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import genTmpFilePath from 'wsemi/src/genTmpFilePath.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import chkFpIn from './_chkFpIn.mjs'


//FP_EXE, opt.fpExe之預設值
let FP_EXE = `C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe`

//MSG_NO_EXE, 未給opt.fpExe而預設位置沒有執行檔之訊息(呼叫端未給值, 不報為opt.fpExe無效)
let MSG_NO_EXE = 'no Tecplot executable at the default location: give its location in opt.fpExe'

//RE_BAD_CWD, 工作目錄之絕對路徑不得含之字元: 單引號與控制字元
let RE_BAD_CWD = /[\x00-\x1f\x7f']/ // eslint-disable-line no-control-regex


//chkFps, 檢測fpLay與fpOut, 有效回傳空字串, 無效回傳說明字串(只帶參數名與種類, 不回顯輸入值)
let chkFps = (fpLay, fpOut) => {

    //fpLay, fpOut
    let msg = chkPath(fpLay, 'fpLay', { nonBlank: true }) || chkPath(fpOut, 'fpOut', { nonBlank: true })
    if (msg !== '') {
        return msg
    }

    //fpOut須指向檔案: 既有資料夾無法被取代, 以分隔符結尾者原會產出以資料夾名為名之png檔
    if (/[\\/]$/.test(fpOut) || fsIsFolder(fpOut)) {
        return 'invalid fpOut: must be a file path'
    }

    //名稱不為Windows所接受者: 否則既存之此類舊檔於moveToOut步驟2被刪除後, 步驟3之改名才失敗
    msg = chkPath(path.resolve(fpOut), 'fpOut', { winName: true })
    if (msg !== '') {
        return msg
    }

    //fpLay, 檔案須存在
    msg = chkFpIn(fpLay, 'fpLay')
    if (msg !== '') {
        return msg
    }

    //兩者不得為同一檔(含大小寫不同、經目錄連結): 否則來源lay被png取代
    if (fsIsSameFile(fpLay, fpOut)) {
        return 'invalid fpOut: must not be the same file as fpLay'
    }

    return ''
}


//runTecplot, 執行Tecplot, timeoutMs為null時不限時間, 到期時由execProcess結束所起之行程連同其子行程, 並以帶code之Error拒絕; 其餘失敗原樣reject execProcess之字串
let runTecplot = async(fpExe, args, timeoutMs) => {
    let bTimeout = false
    let onTrace = (ev) => {
        if (ev.type === 'settle') {
            bTimeout = ev.reason === 'timeout'
        }
    }
    try {
        await execProcess(fpExe, args, { timeout: timeoutMs, onTrace }) //預設spawn
    }
    catch (err) {
        if (bTimeout) {
            let e = new Error('Tecplot did not finish within opt.timeoutMs')
            e.code = 'ETIMEDOUT'
            throw e
        }
        throw err
    }
}


//statFile, 取檔案之修改時間與大小, 不存在或非檔案回傳null
let statFile = (fp) => {
    try {
        let st = fs.statSync(fp)
        return st.isFile() ? { mtimeMs: st.mtimeMs, size: st.size } : null
    }
    catch (err) {
        return null
    }
}


//getErrOfBatchLog, 取Tecplot批次模式於cwd所寫batch.log內以Err開頭之行(錯誤原因, 例如Cannot find font input file), 以' | '串接
//stBefore為執行前之statFile結果, 執行後之修改時間與大小皆未變者視為本次未寫(舊內容之錯誤不附入), 無法讀取回傳空字串
let getErrOfBatchLog = (fpBatchLog, stBefore) => {
    let st = statFile(fpBatchLog)
    if (st === null) {
        return ''
    }
    if (stBefore !== null && st.mtimeMs === stBefore.mtimeMs && st.size === stBefore.size) {
        return ''
    }
    try {
        let ls = sep(fs.readFileSync(fpBatchLog, 'utf8'), '\n') //sep會去除各行頭尾空白(含\r)
        return ls.filter((v) => v.indexOf('Err') === 0).join(' | ')
    }
    catch (err) {
        return ''
    }
}


//isFileSafe, 判斷fp是否為檔案(fsIsFile, 連結與資料夾皆否); 其狀態查詢拋錯時(例如lstat回報不存在以外之錯誤, 或檔案於前後兩次查詢之間被其他行程移走)視為非檔案, 不外洩原始錯誤
//  fsIsFile判斷所用之狀態查詢(stat或lstat)與次數隨wsemi版本而異, 此處不依賴; 視為非檔案時不刪舊檔, 由步驟3之改名(目的已存在即失敗)把關
let isFileSafe = (fp) => {
    try {
        return fsIsFile(fp)
    }
    catch (err) {
        return false
    }
}


//rmCopy, 清除fpOut同資料夾之暫存複本, 回傳附加於錯誤訊息之字串: 清除失敗時寫明複本路徑與原因(使呼叫端得知殘留), 否則為空字串
let rmCopy = (fpCopy) => {
    let r = fsDeleteFile(fpCopy)
    return get(r, 'error') ? `; the temporary copy [${fpCopy}] could not be removed: ${getErrorMessage(r.error)}` : ''
}


//moveToOut, 將暫存png(位於cwd)移至fpOutAbs(fpOut為呼叫端給定之字串, 僅用於訊息), 成功回傳空字串, 失敗回傳錯誤訊息
//  wsemi以說明字串或Error回報失敗, 皆以getErrorMessage取其文字(直接相接Error會多出「Error: 」)
//  fsRenameFile以renameSync改名, 跨磁碟必失敗, 且目的檔已存在時回傳error而不改名, 故分三步:
//  1.複製至fpOutAbs同資料夾之暫存複本fpCopy(上層資料夾不存在時由fsCopyFile建立); 失敗則舊fpOutAbs不動
//  2.fpOutAbs已存在(檔案)則刪除(覆寫); 失敗則清除fpCopy, 舊fpOutAbs不動
//  3.同資料夾內將fpCopy改名為fpOutAbs; 失敗時若舊檔已於步驟2刪除, 則保留fpCopy(新圖)並將其路徑寫入錯誤訊息, 否則清除fpCopy
let moveToOut = (fpTempPng, fpOut, fpOutAbs) => {
    let pre = `can not move exported png to fpOut[${fpOut}]`

    //fpCopy, 與cwd下之暫存png(_tecplot_pic_)不同名, 使fpOut位於cwd時兩者不相撞
    let fpCopy = genTmpFilePath('png', { fd: path.dirname(fpOutAbs), prefix: '_tecplot_out_' })

    //1.
    let rc = fsCopyFile(fpTempPng, fpCopy)
    if (get(rc, 'error')) {
        let sfx = rmCopy(fpCopy) //複製中途失敗可能留下殘檔
        return `${pre}: can not copy exported png to [${fpCopy}]: ${getErrorMessage(rc.error)}${sfx}`
    }

    //2.
    let bDeleted = false
    if (isFileSafe(fpOutAbs)) {
        let rd = fsDeleteFile(fpOutAbs)
        if (get(rd, 'error')) {
            let sfx = rmCopy(fpCopy)
            return `${pre}: can not overwrite existing file: ${getErrorMessage(rd.error)}${sfx}`
        }
        bDeleted = true
    }

    //3.
    let rr = fsRenameFile(fpCopy, fpOutAbs)
    if (get(rr, 'error')) {
        if (bDeleted) {
            return `${pre}: ${getErrorMessage(rr.error)}; the old file has been deleted, the exported png is kept at [${fpCopy}]`
        }
        let sfx = rmCopy(fpCopy)
        return `${pre}: ${getErrorMessage(rr.error)}${sfx}`
    }

    return ''
}


/**
 * 呼叫Tecplot執行檔執行巨集(*.mcr)，將lay輸出(export)為png圖檔
 *
 * 全部檢測先於建立暫存檔與執行Tecplot，無效即throw Error，不產生任何檔案、不動既有檔，錯誤訊息只帶參數名與種類，不回顯輸入值，依序為：
 * (1)fpLay與fpOut須為非空且非純空白字串、不含NUL，訊息如'invalid fpLay: must be a non-empty string'
 * (2)fpOut不得為既存資料夾或以'/'、'\'結尾，訊息'invalid fpOut: must be a file path'；Windows上其路徑之任一段名稱不得以點或半形空白結尾，亦不得為不帶副檔名之保留名(如nul、con；nul.png可用)，訊息'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'
 * (3)fpLay之檔案須存在，訊息'invalid fpLay: must be an existing file'；fpOut與fpLay不得為同一檔(含大小寫不同、經目錄連結者)，訊息'invalid fpOut: must not be the same file as fpLay'
 * (4)opt.fpExe決定執行哪支程式，給了而無效者不退回預設，訊息如'invalid opt.fpExe: must be a non-empty string'，檔案不存在為'invalid opt.fpExe: must be an existing file'(指向執行檔之連結可用)；未給而預設位置沒有執行檔為'no Tecplot executable at the default location: give its location in opt.fpExe'；opt給了而非一般物件為'invalid opt: must be a readable object'；其餘選項無效時取預設(opt.debug為true時提示)
 * (5)工作目錄(cwd)之絕對路徑寫入巨集，不可含單引號與控制字元，訊息'invalid working directory: must not contain a single quote or control characters'
 *
 * 給了opt.timeoutMs而Tecplot未於期限內結束時，結束所起之程式連同其子行程、清除暫存檔後throw Error('Tecplot did not finish within opt.timeoutMs')，其code為'ETIMEDOUT'，既有fpOut不動；未給時不限時間(Tecplot停住時，如等候授權，本函數亦一直等待)。
 *
 * 內部於cwd產生暫存巨集與暫存png(檔名含行程編號與隨機碼，同時呼叫不相撞)，透過Tecplot批次模式產圖後移至fpOut，成敗皆清除cwd之暫存檔。移至fpOut分三步(可跨磁碟)：①複製到fpOut同資料夾之暫存複本(`_tecplot_out_*.png`，上層資料夾不存在時建立)；②fpOut已存在(檔案)則刪除(覆寫)；③同資料夾內將暫存複本改名為fpOut。①失敗或②失敗(例如舊檔被其他程式鎖住)時throw，舊fpOut不動、暫存複本清除；③失敗(例如fpOut於執行期間被換成資料夾)時throw，若舊檔已於②刪除則保留暫存複本(新圖)並於訊息寫明其路徑；以上訊息皆以`can not move exported png to fpOut[`開頭，暫存複本無法清除時於訊息末寫明其路徑與原因。Tecplot未產出png時throw，訊息以`can not export fpOut[`開頭，若本次執行有寫入cwd之batch.log，則於其後附`, batch.log: `與該檔以Err開頭之行(以` | `串接)。Tecplot啟動失敗或離開碼非0時，原樣reject execProcess回傳之字串。
 *
 * @param {String} fpLay 輸入Tecplot的lay檔案位置字串
 * @param {String} fpOut 輸入另存png圖檔之檔案位置字串，已存在時覆寫
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.head='#!MC 1400'] 輸入巨集開頭字串，須為非空字串，無效視為未給，預設'#!MC 1400'
 * @param {String} [opt.fpExe='C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe'] 輸入Tecplot執行檔位置字串，須為既存檔案，給了而無效、或未給而預設位置沒有執行檔即throw，預設'C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe'
 * @param {Number} [opt.widthPic=1000] 輸入輸出圖片寬度正整數(數字字串亦可)，無效視為未給，預設1000
 * @param {Number} [opt.timeoutMs=null] 輸入等候Tecplot結束之毫秒數正整數(數字字串亦可)，1至2147483647，無效視為未給，預設null代表不限時間
 * @param {Boolean} [opt.debug=false] 輸入是否於上列視為未給之選項為無效值、或opt含未宣告之鍵時輸出提示布林值，須恰為true才生效，同一鍵每個行程只提示一次，預設false
 * @param {Function} [opt.funLog=null] 輸入提示之輸出函數，格式為(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @return {Promise} 回傳Promise，resolve回傳undefined，reject回傳錯誤(輸入無效、逾時、未產出png或無法移至fpOut為Error，Tecplot啟動失敗或離開碼非0為字串)
 * @example
 *
 * await execExportPng('./ttt.lay', './out.png')
 *
 */
let execExportPng = async(fpLay, fpOut, opt = {}) => {

    //check, 全部檢測先於建立暫存檔與執行Tecplot, 訊息不回顯輸入值
    let msg = chkFps(fpLay, fpOut)
    if (msg !== '') {
        throw new Error(msg)
    }

    //fpLay
    fpLay = path.resolve(fpLay)

    //fpOutAbs, 於第一次await前固定絕對路徑, 避免等待期間cwd被改動而使覆寫(含刪除舊檔)落在別的資料夾
    let fpOutAbs = path.resolve(fpOut)

    //opt
    let rd = getOptReader('w-mesh-tecplot execExportPng', opt, { known: ['head', 'fpExe', 'widthPic', 'timeoutMs'] })

    //head
    let head = rd('head', '#!MC 1400', isestr, 'a non-empty string', '#!MC 1400')

    //fpExe, 決定執行哪支程式, 給了而無效者拒絕, 不退回預設
    let fpExe = rd.strictPath('fpExe', FP_EXE, { nonBlank: true })
    if (!fsIsFile(fpExe, { followLink: true })) { //連結依其所指之檔判定(同其他輸入檔)
        throw new Error(rd.status('fpExe') === 'absent' ? MSG_NO_EXE : `invalid opt.fpExe: must be an existing file`)
    }

    //widthPic
    let widthPic = rd.int('widthPic', 1000, { min: 1 }, 'an integer greater than 0')

    //timeoutMs, null為不限時間
    let timeoutMs = rd.int('timeoutMs', null, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //fdWork, 工作目錄, 其下暫存png之絕對路徑以單引號括住寫入巨集, 含單引號或控制字元者會使Tecplot讀錯路徑
    let fdWork = process.cwd()
    if (RE_BAD_CWD.test(fdWork)) {
        throw new Error(`invalid working directory: must not contain a single quote or control characters`)
    }

    //fpTempPng, 檔名含行程編號與隨機碼(genTmpFilePath), 使同一行程與跨行程(同cwd)同時呼叫時暫存png、暫存巨集與同資料夾暫存複本之名皆唯一
    let fpTempPng = genTmpFilePath('png', { fd: fdWork, prefix: '_tecplot_pic_' })

    //fpTempMcr
    let fpTempMcr = genTmpFilePath('mcr', { fd: fdWork, prefix: '_tecplot_export_' })

    //t
    let t = `

${head}
# Created by Tecplot

$!EXPORTSETUP EXPORTFORMAT = PNG
$!EXPORTSETUP IMAGEWIDTH = ${widthPic}
$!EXPORTSETUP EXPORTFNAME = '${fpTempPng}'
$!EXPORT
  EXPORTREGION = CURRENTFRAME

        `
    t = trim(t) //head要放第一列, 故需要trim

    //fpBatchLog, Tecplot批次模式於cwd寫batch.log(含錯誤原因), 記下執行前狀態以判斷是否為本次所寫
    let fpBatchLog = path.join(fdWork, 'batch.log')
    let stBatchLog = statFile(fpBatchLog)

    //b, errMove
    let b = false
    let errMove = ''
    try {

        //writeFileSync, 寫入失敗(含部分寫入)亦由下方finally清除
        fs.writeFileSync(fpTempMcr, t, 'utf8')

        //runTecplot
        await runTecplot(fpExe, ['-b', fpLay, '-p', fpTempMcr], timeoutMs)

        //b
        b = fsIsFile(fpTempPng)

        //moveToOut
        if (b) {
            errMove = moveToOut(fpTempPng, fpOut, fpOutAbs)
        }

    }
    finally {

        //fsDeleteFileSafe, 無論成敗(含execProcess reject與逾時)皆清除暫存巨集與暫存png; 逾時而被結束之行程可能稍後才放開檔案, 故用含占用重試者
        fsDeleteFileSafe(fpTempPng)
        fsDeleteFileSafe(fpTempMcr)

    }

    //check
    if (!b) {
        let msgLog = getErrOfBatchLog(fpBatchLog, stBatchLog)
        throw new Error(`can not export fpOut[${fpOut}]${msgLog ? `, batch.log: ${msgLog}` : ''}`)
    }
    if (errMove) {
        throw new Error(errMove)
    }

}


export default execExportPng
