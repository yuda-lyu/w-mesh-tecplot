import execExportPng from '../../src/execExportPng.mjs'


//於本行程之工作目錄(由呼叫端以spawn之cwd指定)執行一次execExportPng, 結果以JSON印至stdout: { ok, isErr, message }
//  供測試「工作目錄之名稱」對execExportPng之影響, 不改動測試行程本身之工作目錄
//
//用法: node runExportPng.mjs <fpLay> <fpOut> <fpExe>
let [fpLay, fpOut, fpExe] = process.argv.slice(2)
execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
    .then(() => {
        console.log(JSON.stringify({ ok: true }))
    })
    .catch((err) => {
        console.log(JSON.stringify({ ok: false, isErr: err instanceof Error, message: err instanceof Error ? err.message : String(err) }))
    })
