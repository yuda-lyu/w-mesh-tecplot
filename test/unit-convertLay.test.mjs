import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import convertLay from '../src/convertLay.mjs'


//範本與本模組同層(src/), 以測試檔位置定位(鏡像根之測試即讀鏡像根之範本)
let fdSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
let fdBase = path.resolve('./test/_tmp/unit-convertLay')
let nFd = 0

//mkd, 建立本案專用之空資料夾
let mkd = () => {
    nFd++
    let fd = path.join(fdBase, `c${nFd}`)
    fs.mkdirSync(fd, { recursive: true })
    return fd
}

//視角19鍵(來源lay內須能解析為數字)與輸出名fn, 以不同數值填入範本佔位符, 作為「來源lay」
let KP = {
    XDETAIL_RANGEMIN: -5,
    XDETAIL_RANGEMAX: 105,
    XDETAIL_GRSPACING: 20,
    YDETAIL_RANGEMIN: -6,
    YDETAIL_RANGEMAX: 106,
    YDETAIL_GRSPACING: 21,
    ZDETAIL_RANGEMIN: -12,
    ZDETAIL_RANGEMAX: 2,
    ZDETAIL_GRSPACING: 5,
    ROTATEORIGIN_X: 50,
    ROTATEORIGIN_Y: 51,
    ROTATEORIGIN_Z: -5,
    PSIANGLE: 45,
    THETAANGLE: -30,
    ALPHAANGLE: 0,
    VIEWERPOSITION_X: 550,
    VIEWERPOSITION_Y: -816,
    VIEWERPOSITION_Z: 702,
    VIEWWIDTH: 220,
}

//fill, 以split/join取代佔位符(不經正則與取代字串之特殊序列)
let fill = (c, kp) => {
    for (let k of Object.keys(kp)) {
        c = c.split(`{${k}}`).join(String(kp[k]))
    }
    return c
}

//rdTmp, 讀範本(原樣, 不轉換換行)
let rdTmp = (type) => {
    return fs.readFileSync(path.join(fdSrc, `_tecplot_simple_${type}.lay.tmp`), 'utf8')
}

//bump, 把lay內切片區段之數值(座標X/Y/Z與NUMINTERMEDIATESLICES)改為不同之值, 回傳{ c, n }; 只改$!SLICEATTRIBUTES群組內「STARTPOSITION/ENDPOSITION/PRIMARYPOSITION之下3行座標」與「NUMINTERMEDIATESLICES」
let bump = (c) => {
    let lines = c.split('\n')
    let g = 0
    let n = 0
    for (let k = 0; k < lines.length; k++) {
        let v = lines[k]
        let m = v.match(/^\$!SLICEATTRIBUTES\s+(\d+)/)
        if (m) {
            g = 1
            continue
        }
        if (v.indexOf('$!SLICELAYERS') >= 0) {
            g = 0
            continue
        }
        if (g === 0) {
            continue
        }
        let t = v.trim()
        if (t === 'PRIMARYPOSITION' || t === 'STARTPOSITION' || t === 'ENDPOSITION') {
            for (let i = 2; i <= 4; i++) {
                lines[k + i] = lines[k + i].replace(/=[^\r\n]*/, `= ${1000 + n}.5`)
                n++
            }
        }
        else if (t.indexOf('NUMINTERMEDIATESLICES = ') === 0) {
            lines[k] = lines[k].replace(/=[^\r\n]*/, `= ${n + 3}`)
            n++
        }
    }
    return { c: lines.join('\n'), n }
}

//capture, 執行fun並記錄其間之console.log
let capture = (fun) => {
    let logs = []
    let log = console.log
    console.log = (...args) => {
        logs.push(args.join(' '))
    }
    try {
        fun()
    }
    finally {
        console.log = log
    }
    return logs
}


describe('convertLay', function() {

    after(function() {
        //清除本檔之臨時資料夾, 上層test/_tmp為空時一併移除(非空則保留)
        fs.rmSync(fdBase, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.dirname(fdBase))
        }
        catch (err) {}
    })

    describe('mesh and hole: the template with the 19 view values and fn filled in (unchanged)', function() {

        for (let type of ['mesh', 'hole']) {
            it(`${type}: the output is the template with the placeholders replaced, byte for byte (CRLF and indentation kept)`, function() {
                let fd = mkd()
                let fpIn = path.join(fd, 'in.lay')
                let fpOut = path.join(fd, 'out.lay')
                fs.writeFileSync(fpIn, fill(rdTmp(type), { ...KP, fn: 'in.dat' }), 'utf8')
                convertLay(fpIn, 'abc.dat', type, fpOut)
                let c = fs.readFileSync(fpOut, 'utf8')
                assert.strictEqual(c, fill(rdTmp(type), { ...KP, fn: 'abc.dat' }))
                assert.ok(c.includes('\r\n'))
            })
        }

    })

    describe('slice: the template keeps its indentation, blank lines and line endings; only the sliced values change', function() {

        it('the output is the source lay itself when the source differs from the template only by the slice values and fn', function() {
            //來源lay=範本填入19鍵與fn並改切片數值; 輸出須與來源lay逐位相同(縮排、CRLF、空行皆保留)
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            let { c, n } = bump(fill(rdTmp('slice'), { ...KP, fn: 'abc.dat' }))
            assert.ok(n >= 70, `the template should have at least 70 slice values (${n})`) //夾具自檢: 確有大量切片數值被改動
            fs.writeFileSync(fpIn, c, 'utf8')
            let logs = capture(() => {
                convertLay(fpIn, 'abc.dat', 'slice', fpOut)
            })
            let out = fs.readFileSync(fpOut, 'utf8')
            assert.strictEqual(out, c)
            assert.deepStrictEqual(logs, []) //來源lay之切片數值齊全, 無缺漏提醒
        })

        it('the changed lines keep their own indentation and the line ending (X = value stays inside the original line)', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            let tpl = fill(rdTmp('slice'), { ...KP, fn: 'abc.dat' })
            let { c } = bump(tpl)
            fs.writeFileSync(fpIn, c, 'utf8')
            convertLay(fpIn, 'abc.dat', 'slice', fpOut)
            let out = fs.readFileSync(fpOut, 'utf8')
            let lo = out.split('\n')
            let lt = tpl.split('\n')
            assert.strictEqual(lo.length, lt.length, 'same number of lines (blank lines are kept)')
            let changed = 0
            for (let k = 0; k < lo.length; k++) {
                if (lo[k] !== lt[k]) {
                    changed++
                    //改動之行: 僅等號後之值不同, 等號前(含縮排)與行尾之\r相同
                    assert.strictEqual(lo[k].replace(/=[^\r\n]*/, ''), lt[k].replace(/=[^\r\n]*/, ''), `line ${k + 1}`)
                    assert.ok(lo[k].endsWith('\r'), `line ${k + 1} keeps CRLF`)
                    assert.ok(/^\s+\S/.test(lo[k]), `line ${k + 1} keeps its indentation`)
                }
            }
            assert.ok(changed >= 70, `changed lines: ${changed}`)
        })

        it('a source lay without slice sections: the template defaults are kept untouched, the missing keys are reported', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            let tpl = fill(rdTmp('slice'), { ...KP, fn: 'abc.dat' })
            //來源lay: 把切片群組標頭改名使其不被辨識, 即無任何切片設定
            fs.writeFileSync(fpIn, tpl.split('$!SLICEATTRIBUTES').join('$!SLICEATTRIBUTEX'), 'utf8')
            let logs = capture(() => {
                convertLay(fpIn, 'abc.dat', 'slice', fpOut)
            })
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), tpl) //範本預設(含縮排、CRLF、空行)原樣
            assert.strictEqual(logs.length, 1)
            assert.ok(logs[0].startsWith(`[convertLay] slice提醒: 來源lay[${fpIn}]缺少下列切片設定, 已沿用範本預設: SLICE1_PRIMARY_X, SLICE1_PRIMARY_Y, SLICE1_PRIMARY_Z, SLICE1_START_X`), logs[0])
        })

    })

    describe('fnInDat', function() {

        it('is written as it is, also when it contains the special patterns of String.replace', function() {
            for (let type of ['mesh', 'hole', 'slice']) {
                for (let fn of ['a$&b.dat', 'a$$b.dat', 'a$\'b.dat', 'a$`b.dat', '$1.dat', '{PSIANGLE}', 'abc.dat']) { //'abc.dat'為對照
                    let fd = mkd()
                    let fpIn = path.join(fd, 'in.lay')
                    let fpOut = path.join(fd, 'out.lay')
                    fs.writeFileSync(fpIn, fill(rdTmp(type), { ...KP, fn: 'in.dat' }), 'utf8')
                    convertLay(fpIn, fn, type, fpOut)
                    assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), fill(rdTmp(type), { ...KP, fn }), `${type} ${fn}`)
                }
            }
        })

        it('not a non-empty string: throws before reading or writing anything', function() {
            let fd = mkd()
            let fpOut = path.join(fd, 'out.lay')
            for (let v of [undefined, null, '', 5, {}, ['a']]) {
                assert.throws(() => convertLay(path.join(fd, 'not-exist.lay'), v, 'mesh', fpOut), (err) => err instanceof Error && err.message === 'invalid fnInDat: must be a non-empty string')
            }
            assert.deepStrictEqual(fs.readdirSync(fd), [])
        })

    })

    describe('type', function() {

        it('an unknown type throws before writing anything', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...KP, fn: 'x' }), 'utf8')
            //只斷言拋出Error且訊息以'invalid type'起首, 不固定訊息之其餘內容(既有訊息回顯輸入值, 屬K9已知落差, 見rulebook R-LAY-01)
            for (let type of ['abc', '', undefined, null]) {
                assert.throws(() => convertLay(fpIn, 'abc', type, fpOut), (err) => err instanceof Error && err.message.startsWith('invalid type'))
            }
            assert.ok(!fs.existsSync(fpOut))
        })

    })

})
