import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import each from 'lodash-es/each.js'
import isestr from 'wsemi/src/isestr.mjs'
import split from 'wsemi/src/split.mjs'
import parseViewData from './parseViewData.mjs'
import parseSliceData, { eachSliceValue } from './parseSliceData.mjs'


//範本與本模組同層(src/), 以模組位置定位, 不受執行cwd影響
let __dirname = path.dirname(fileURLToPath(import.meta.url))
let fpMesh = path.join(__dirname, '_tecplot_simple_mesh.lay.tmp')
let fpHole = path.join(__dirname, '_tecplot_simple_hole.lay.tmp')
let fpSlice = path.join(__dirname, '_tecplot_simple_slice.lay.tmp')

/**
 * 由來源Tecplot的lay套用內建範本，另存為展示用lay
 *
 * 視角設定(三軸範圍、旋轉原點、視角位置、角度、視距)由來源lay經parseViewData內部解析後，替換範本內對應佔位符；當type為'slice'時，另由parseSliceData就地移植切片起訖點座標與中間切片數，來源lay缺少者沿用範本預設。三種類型之輸出皆保留範本之縮排、空行與換行(CRLF)，只替換佔位符與切片數值。
 *
 * @param {String} fpInLay 輸入來源Tecplot的lay檔案位置字串，供內部解析視角與切片設定
 * @param {String} fnInDat 輸入資料集名稱字串，替換範本內{fn}佔位符，逐字寫出(含$&、$$等字樣者亦同)，須為非空字串，否則拋出錯誤
 * @param {String} type 輸入範本類型字串，可選'mesh'、'hole'、'slice'
 * @param {String} fpOutLay 輸入另存展示用lay之檔案位置字串
 * @example
 *
 * convertLay('./ttt.lay', 'abc', 'mesh', './out_mesh.lay')
 *
 */
let convertLay = (fpInLay, fnInDat, type, fpOutLay) => {

    //check, 無效者先於讀寫即拋錯(原會把undefined、null等字樣寫入lay)
    if (!isestr(fnInDat)) {
        throw new Error('invalid fnInDat: must be a non-empty string')
    }

    let c = ''
    if (type === 'mesh') {
        c = fs.readFileSync(fpMesh, 'utf8')
    }
    else if (type === 'hole') {
        c = fs.readFileSync(fpHole, 'utf8')
    }
    else if (type === 'slice') {
        c = fs.readFileSync(fpSlice, 'utf8')
    }
    else {
        throw new Error(`invalid type[${type}]`)
    }

    //視角19鍵由來源lay內部解析(與slice對稱), 併入fn(來源lay給不出的輸出名)後替換範本佔位符
    let kp = {
        ...parseViewData(fpInLay),
        fn: fnInDat,
    }
    each(kp, (v, k) => {
        c = c.replaceAll(`{${k}}`, () => v) //以函數給值, 免值內之$&、$$、$'、$`被當成替換樣式
    })

    //slice型: 由來源lay就地移植切片起訖點座標與中間切片數
    //容錯: 走訪範本內每個切片數值, 來源有值就覆寫, 來源缺的沿用範本預設並console.log提醒
    //範本逐行切開須保留縮排、空行與行尾之\r(用split, 不用sep: sep會trim各行並剔除空行, 輸出即失去縮排與空行且CRLF變LF), 以join('\n')原樣接回
    if (type === 'slice') {
        let src = parseSliceData(fpInLay)
        let vs = split(c, '\n')
        let miss = []
        eachSliceValue(vs, (key, k, val) => {
            if (isestr(src[key])) {
                vs[k] = vs[k].replace(/=[^\r\n]*/, () => `= ${src[key]}`) //保留範本縮排與換行, 只換等號後的值
            }
            else {
                miss.push(key)
            }
        })
        if (miss.length > 0) {
            console.log(`[convertLay] slice提醒: 來源lay[${fpInLay}]缺少下列切片設定, 已沿用範本預設: ${miss.join(', ')}`)
        }
        c = vs.join('\n')
    }

    fs.writeFileSync(fpOutLay, c, 'utf8')

}


export default convertLay
