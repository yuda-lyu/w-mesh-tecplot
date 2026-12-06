import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import wmt from '../src/WMeshTecplot.mjs'


let fpSelf = fileURLToPath(import.meta.url)
let fdBase = path.resolve('./test/_tmp/read')


describe('read', function() {

    after(function() {
        //清除本檔之臨時資料夾, 上層test/_tmp為空時一併移除(非空則保留)
        fs.rmSync(fdBase, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.dirname(fdBase))
        }
        catch (err) {}
    })

    //readTecplot尚待開發(檔案過大不使用自動化test讀實檔): 與readVtk一致, 一律reject Error, 不讀檔、不輸出至console, 不以resolve(null)假裝讀取成功
    describe('readTecplot is not implemented: always rejects, never pretends success', function() {

        it('rejects Error("readTecplot is not implemented") for any arguments', async function() {
            let fpOut = path.join(fdBase, 'out.dat')
            for (let args of [[], [fpSelf], [fpSelf, 'name', fpOut], ['./not-exist.dat'], [null, undefined, null], [5, {}, []]]) {
                await assert.rejects(wmt.readTecplot(...args), (err) => {
                    assert.ok(err instanceof Error, 'should reject with an Error')
                    assert.strictEqual(err.message, 'readTecplot is not implemented')
                    return true
                })
            }
        })

        it('does not print to the console and does not create the output file', async function() {
            fs.rmSync(fdBase, { recursive: true, force: true }) //不依賴前次殘留或他案建立之資料夾
            let fpOut = path.join(fdBase, 'out2.dat')
            let logs = []
            let log = console.log
            console.log = (...args) => {
                logs.push(args)
            }
            try {
                await assert.rejects(wmt.readTecplot(fpSelf, 'name', fpOut))
            }
            finally {
                console.log = log
            }
            assert.deepStrictEqual(logs, [])
            assert.ok(!fs.existsSync(fpOut))
            assert.ok(!fs.existsSync(fdBase))
        })

        it('the main entry still exposes readTecplot and writeTecplot as functions', function() {
            assert.deepStrictEqual(Object.keys(wmt).sort(), ['readTecplot', 'writeTecplot'])
            assert.strictEqual(typeof wmt.readTecplot, 'function')
            assert.strictEqual(typeof wmt.writeTecplot, 'function')
        })

    })

})
