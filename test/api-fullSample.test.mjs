import assert from 'assert'
import fs from 'fs'
import path from 'path'
import wmt from '../src/WMeshTecplot.mjs'


//全樣本: 真實網格(_mesh/mesh.json, 約4百萬節點、66萬餘元素, 411 MB)經writeTecplot寫出之結果, 須與該網格實際輸出之Tecplot檔(_mesh/cv2tecplot.dat, 140 MB)逐位相同
//_mesh不入版控(體積過大), 無樣本時略過; 小樣本之位元組比對見write.test.mjs
let fpMesh = path.resolve('./_mesh/mesh.json')
let fpDat = path.resolve('./_mesh/cv2tecplot.dat')
let fdBase = path.resolve('./test/_tmp/api-fullSample')

//sameFile, 以分塊比對兩檔是否逐位相同(不整檔讀入), 回傳第一個不同之位元組位置(相同回傳-1)
let sameFile = (fp1, fp2) => {
    let s1 = fs.statSync(fp1).size
    let s2 = fs.statSync(fp2).size
    if (s1 !== s2) {
        return Math.min(s1, s2)
    }
    let CH = 8 * 1024 * 1024
    let b1 = Buffer.alloc(CH)
    let b2 = Buffer.alloc(CH)
    let h1 = fs.openSync(fp1, 'r')
    let h2 = fs.openSync(fp2, 'r')
    try {
        let pos = 0
        while (pos < s1) {
            let n1 = fs.readSync(h1, b1, 0, CH, pos)
            let n2 = fs.readSync(h2, b2, 0, CH, pos)
            if (n1 !== n2 || n1 === 0) {
                return pos
            }
            if (Buffer.compare(b1.subarray(0, n1), b2.subarray(0, n2)) !== 0) {
                for (let i = 0; i < n1; i++) {
                    if (b1[i] !== b2[i]) {
                        return pos + i
                    }
                }
            }
            pos += n1
        }
        return -1
    }
    finally {
        fs.closeSync(h1)
        fs.closeSync(h2)
    }
}


describe('api-fullSample', function() {

    after(function() {
        //清除本檔之臨時資料夾, 上層test/_tmp為空時一併移除(非空則保留)
        fs.rmSync(fdBase, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.dirname(fdBase))
        }
        catch (err) {}
    })

    it('writeTecplot of the real mesh equals the Tecplot file written from it (byte for byte)', async function() {
        this.timeout(600000)
        if (!fs.existsSync(fpMesh) || !fs.existsSync(fpDat)) {
            this.skip() //_mesh不入版控
        }
        let m = JSON.parse(fs.readFileSync(fpMesh, 'utf8'))
        m = { ...m, name: 'cv2tecplot' }
        fs.mkdirSync(fdBase, { recursive: true })
        let fp = path.join(fdBase, 'out.dat')
        let ret = await wmt.writeTecplot(m, fp)
        assert.strictEqual(ret, undefined)
        assert.deepStrictEqual(fs.readdirSync(fdBase), ['out.dat'])
        assert.strictEqual(sameFile(fp, fpDat), -1, 'the output differs from the real Tecplot file')
    })

})
