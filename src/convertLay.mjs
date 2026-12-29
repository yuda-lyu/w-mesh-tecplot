import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import each from 'lodash-es/each.js'
import isestr from 'wsemi/src/isestr.mjs'
import split from 'wsemi/src/split.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import chkFpIn from './_chkFpIn.mjs'
import parseViewData from './parseViewData.mjs'
import parseSliceData, { eachSliceValue } from './parseSliceData.mjs'


//範本與本模組同層(src/), 以模組位置定位, 不受執行cwd影響
let __dirname = path.dirname(fileURLToPath(import.meta.url))
let fpMesh = path.join(__dirname, '_tecplot_simple_mesh.lay.tmp')
let fpHole = path.join(__dirname, '_tecplot_simple_hole.lay.tmp')
let fpSlice = path.join(__dirname, '_tecplot_simple_slice.lay.tmp')

//資料集名稱不得含之字元: 單引號與雙引號(範本以「'"名稱"'」括住名稱, 名稱含引號會提早結束字串)、控制字元(含換行, 會把該行拆成多行)
let RE_BAD_FN = /[\x00-\x1f\x7f'"]/ // eslint-disable-line no-control-regex


//chkInput, 檢測四個輸入參數(先於任何讀寫), 有效回傳空字串, 無效回傳說明字串(只帶參數名與種類, 不回顯輸入值)
let chkInput = (fpInLay, fnInDat, type, fpOutLay) => {

    //fpInLay
    let msg = chkPath(fpInLay, 'fpInLay', { nonBlank: true })
    if (msg !== '') {
        return msg
    }

    //fnInDat
    if (!isestr(fnInDat)) {
        return 'invalid fnInDat: must be a non-empty string'
    }
    if (RE_BAD_FN.test(fnInDat)) {
        return 'invalid fnInDat: must be a single-line string without quotes or control characters'
    }

    //type
    if (type !== 'mesh' && type !== 'hole' && type !== 'slice') {
        return `invalid type: must be one of 'mesh', 'hole', 'slice'`
    }

    //fpOutLay
    msg = chkPath(fpOutLay, 'fpOutLay', { nonBlank: true })
    if (msg !== '') {
        return msg
    }
    if (/[\\/]$/.test(fpOutLay) || fsIsFolder(fpOutLay)) {
        return 'invalid fpOutLay: must be a file path'
    }
    msg = chkPath(path.resolve(fpOutLay), 'fpOutLay', { winName: true })
    if (msg !== '') {
        return msg
    }

    //fpInLay, 檔案須存在
    return chkFpIn(fpInLay, 'fpInLay')
}


/**
 * 由來源Tecplot的lay套用內建範本，另存為展示用lay
 *
 * 視角設定(三軸範圍、旋轉原點、視角位置、角度、視距)由來源lay經parseViewData內部解析後，替換範本內對應佔位符；當type為'slice'時，另由parseSliceData就地移植切片起訖點座標與中間切片數，來源lay缺少者沿用範本預設，來源lay有值而範本沒有對應處者不會寫入輸出，兩者皆於console.log提醒是哪些設定(訊息不含來源lay之路徑)。三種類型之輸出皆保留範本之縮排、空行與換行(CRLF)，只替換佔位符與切片數值。
 *
 * 四個參數皆先檢測才讀寫，無效即throw Error，不建立任何檔案、不動既有輸出檔，錯誤訊息只帶參數名與種類，不回顯輸入值，如'invalid fpInLay: must be a non-empty string'、'invalid fpInLay: must be an existing file'、"invalid type: must be one of 'mesh', 'hole', 'slice'"。來源lay之視角設定缺少或非有效數字亦throw Error，如'invalid PSIANGLE: must be a valid number'
 *
 * 輸出檔為整檔取代：先寫入同資料夾之暫存檔，完整寫完才取代，寫入失敗時throw Error而既有輸出檔不變、不留暫存檔；fpOutLay可與fpInLay為同一檔(先讀完才寫)。fpOutLay為指向檔案之連結時，寫入其所指之檔而連結保留
 *
 * @param {String} fpInLay 輸入來源Tecplot的lay檔案位置字串，供內部解析視角與切片設定
 * @param {String} fnInDat 輸入資料集名稱字串，替換範本內{fn}佔位符，逐字寫出(含$&、$$等字樣者亦同)，須為非空字串，且不得含單引號、雙引號與控制字元(含換行)，否則拋出錯誤
 * @param {String} type 輸入範本類型字串，可選'mesh'、'hole'、'slice'
 * @param {String} fpOutLay 輸入另存展示用lay之檔案位置字串，已存在時覆寫，其上層資料夾須已存在，不得為既存資料夾或以'/'、'\'結尾；Windows上路徑之任一段名稱不得以點或半形空白結尾，亦不得為不帶副檔名之保留名(如nul、con)
 * @example
 *
 * convertLay('./ttt.lay', 'abc', 'mesh', './out_mesh.lay')
 *
 */
let convertLay = (fpInLay, fnInDat, type, fpOutLay) => {

    //check, 無效者先於讀寫即拋錯
    let msg = chkInput(fpInLay, fnInDat, type, fpOutLay)
    if (msg !== '') {
        throw new Error(msg)
    }

    //c, 範本
    let fpTmp = fpSlice
    if (type === 'mesh') {
        fpTmp = fpMesh
    }
    else if (type === 'hole') {
        fpTmp = fpHole
    }
    let c = fs.readFileSync(fpTmp, 'utf8')

    //視角19鍵由來源lay內部解析(與slice對稱), 併入fn(來源lay給不出的輸出名)後替換範本佔位符
    let kp = {
        ...parseViewData(fpInLay),
        fn: fnInDat,
    }
    each(kp, (v, k) => {
        c = c.replaceAll(`{${k}}`, () => v) //以函數給值, 免值內之$&、$$、$'、$`被當成替換樣式
    })

    //slice型: 由來源lay就地移植切片起訖點座標與中間切片數
    //容錯: 走訪範本內每個切片數值, 來源有值就覆寫, 來源缺的沿用範本預設, 來源有值而範本無對應處者不帶入, 後兩者皆console.log提醒
    //範本逐行切開須保留縮排、空行與行尾之\r(用split, 不用sep: sep會trim各行並剔除空行, 輸出即失去縮排與空行且CRLF變LF), 以join('\n')原樣接回
    if (type === 'slice') {
        let src = parseSliceData(fpInLay)
        let vs = split(c, '\n')
        let miss = []
        let used = new Set()
        eachSliceValue(vs, (key, k, val) => {
            used.add(key)
            if (isestr(src[key])) {
                vs[k] = vs[k].replace(/=[^\r\n]*/, () => `= ${src[key]}`) //保留範本縮排與換行, 只換等號後的值
            }
            else {
                miss.push(key)
            }
        })
        let extra = Object.keys(src).filter((key) => !used.has(key))
        let notes = []
        if (miss.length > 0) {
            notes.push(`來源lay缺少下列切片設定, 已沿用範本預設: ${miss.join(', ')}`)
        }
        if (extra.length > 0) {
            notes.push(`來源lay之下列切片設定於範本無對應處, 未帶入輸出: ${extra.join(', ')}`)
        }
        if (notes.length > 0) {
            console.log(`[convertLay] slice提醒: ${notes.join('; ')}`)
        }
        c = vs.join('\n')
    }

    //整檔取代(失敗時既有檔不變); 上層資料夾不存在者照舊視為失敗而不代為建立, 連結照舊寫入其所指之檔
    let r = fsWriteTextAtomic(fpOutLay, c, { name: 'fpOutLay', createParent: false, followLink: true })
    if (r.error) {
        throw r.error instanceof Error ? r.error : new Error(r.error)
    }

}


export default convertLay
