import chkPath from 'wsemi/src/chkPath.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'


//chkFpIn, 檢測輸入檔之位置(內部共用, 於讀檔或執行外部程式之前), 有效回傳空字串, 無效回傳說明字串(只帶參數名與種類, 不回顯輸入值)
//  不先檢測者, 讀檔所拋之原生錯誤其訊息含完整路徑; 連結依其所指之檔判定(同讀檔)
let chkFpIn = (fp, name) => {
    let msg = chkPath(fp, name, { nonBlank: true })
    if (msg !== '') {
        return msg
    }
    return fsIsFile(fp, { followLink: true }) ? '' : `invalid ${name}: must be an existing file`
}


export default chkFpIn
