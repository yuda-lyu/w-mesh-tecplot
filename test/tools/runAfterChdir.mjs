//於資料夾A呼叫writeTecplot或execExportPng後, 立即(同一輪, 未等待)把工作目錄改為資料夾B, 結果以JSON印至stdout: { ok, message }
//  供測試「相對路徑依呼叫當時之工作目錄解讀」, 於子行程執行, 不改動測試行程本身之工作目錄
//
//用法: node runAfterChdir.mjs <資料夾A> <資料夾B> <writeTecplot或execExportPng> <引數陣列之JSON字串>
let [fdA, fdB, name, args] = process.argv.slice(2)
let fun = null
if (name === 'writeTecplot') {
    fun = (await import('../../src/WMeshTecplot.mjs')).default.writeTecplot
}
else {
    fun = (await import('../../src/execExportPng.mjs')).default
}
process.chdir(fdA)
let pm = fun(...JSON.parse(args))
process.chdir(fdB)
pm
    .then(() => {
        console.log(JSON.stringify({ ok: true }))
    })
    .catch((err) => {
        console.log(JSON.stringify({ ok: false, message: err instanceof Error ? err.message : String(err) }))
    })
