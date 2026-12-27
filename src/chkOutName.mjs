import get from 'lodash-es/get.js'
import fsRenameFileCore from 'wsemi/src/fsRenameFileCore.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'


//fsNone, 供fsRenameFileCore使用之替代fs: 任何查詢皆為不存在, 不碰磁碟
let none = () => {
    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
}
let fsNone = { statSync: none, lstatSync: none, renameSync: none }


//chkOutName, 檢測輸出檔之絕對路徑fpAbs是否含Windows上其他程式開不了之名稱(任一段以點或半形空白結尾, 或為不帶副檔名之保留名), 是則回傳以參數名fpOut起首之說明字串, 否則(含非Windows)回傳空字串; 不查詢、不改動磁碟
//  判準須與實際取代輸出檔之wsemi寫檔函數相同, 而wsemi未公開該判定; isFileName之win32Strict另拒nul.txt等寫得出者, 不可用
//  故以同一判定之fsRenameFileCore判定(fsRenameFile之fs固定為Node內建, 不收替代者): 其於查詢檔案之前即依字面拒收目標之名稱, 給替代之fs則其後必以來源不存在結束
function chkOutName(fpAbs) {
    let msg = getErrorMessage(get(fsRenameFileCore(fpAbs, fpAbs, { fs: fsNone }), 'error'))
    let pre = 'invalid fpNew: '
    return msg.startsWith(`${pre}must not contain a name `) ? `invalid fpOut: ${msg.slice(pre.length)}` : ''
}


export default chkOutName
