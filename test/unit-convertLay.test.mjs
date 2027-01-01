import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import convertLay from '../src/convertLay.mjs'
import parseViewData from '../src/parseViewData.mjs'
import parseSliceData from '../src/parseSliceData.mjs'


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

//sliceKeys, 列出lay內各切片設定之鍵(依出現順序), 規則同bump, 與被測碼無關
let sliceKeys = (c) => {
    let lines = c.split('\n')
    let g = ''
    let ks = []
    for (let v of lines) {
        let m = v.match(/^\$!SLICEATTRIBUTES\s+(\d+)/)
        if (m) {
            g = m[1]
        }
        else if (v.indexOf('$!SLICELAYERS') >= 0) {
            g = ''
        }
        else if (g !== '') {
            let t = v.trim()
            let p = t.match(/^(PRIMARY|START|END)POSITION$/)
            if (p) {
                ks.push(`SLICE${g}_${p[1]}_X`, `SLICE${g}_${p[1]}_Y`, `SLICE${g}_${p[1]}_Z`)
            }
            else if (t.indexOf('NUMINTERMEDIATESLICES = ') === 0) {
                ks.push(`SLICE${g}_NUMINTER`)
            }
        }
    }
    return ks
}

//addNumInter, 於第g組切片設定之起首加上一行NUMINTERMEDIATESLICES
let addNumInter = (c, g, n) => {
    let r = c.replace(new RegExp(`(\\$!SLICEATTRIBUTES\\s+${g}[^\\r\\n]*\\r?\\n)`), (m) => `${m}  NUMINTERMEDIATESLICES = ${n}\r\n`)
    assert.notStrictEqual(r, c, `the group ${g} should exist`)
    return r
}

//isErr, 斷言拋出之值為Error且訊息全文相同(訊息規格: 帶參數名, 不回顯輸入值)
let isErr = (msg) => {
    return (err) => {
        assert.ok(err instanceof Error, 'should throw an Error')
        assert.strictEqual(err.message, msg)
        return true
    }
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
            assert.strictEqual(logs[0], `[convertLay] slice提醒: 來源lay缺少下列切片設定, 已沿用範本預設: ${sliceKeys(tpl).join(', ')}`)
        })

        //來源lay有值而範本沒有對應處之切片設定(如範本第3~8組無NUMINTERMEDIATESLICES)不會寫入輸出, 須提醒是哪些, 不得無聲
        it('slice settings of the source lay that have no place in the template are reported', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            let tpl = fill(rdTmp('slice'), { ...KP, fn: 'abc.dat' })
            assert.ok(!sliceKeys(tpl).includes('SLICE3_NUMINTER')) //前提: 範本第3組無此設定
            fs.writeFileSync(fpIn, addNumInter(addNumInter(tpl, 3, 9), 5, 7), 'utf8')
            let logs = capture(() => {
                convertLay(fpIn, 'abc.dat', 'slice', fpOut)
            })
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), tpl)
            assert.deepStrictEqual(logs, ['[convertLay] slice提醒: 來源lay之下列切片設定於範本無對應處, 未帶入輸出: SLICE3_NUMINTER, SLICE5_NUMINTER'])
        })

        //setSlice, 把來源lay內第g組切片設定之某一值改為v, name為'PRIMARYPOSITION'等座標塊(ax為軸)或'NUMINTERMEDIATESLICES'
        let setSlice = (c, g, name, ax, v) => {
            let lines = c.split('\n')
            let k = lines.findIndex((t) => new RegExp(`^\\$!SLICEATTRIBUTES\\s+${g}\\b`).test(t))
            k = lines.findIndex((t, i) => i > k && t.trim().startsWith(name))
            k += ax === '' ? 0 : 2 + ['X', 'Y', 'Z'].indexOf(ax)
            assert.ok(lines[k].trim().startsWith(ax === '' ? name : `${ax} = `), lines[k]) //夾具自檢: 確為該設定之行
            lines[k] = lines[k].replace(/=[^\r\n]*/, () => `= ${v}`)
            return lines.join('\n')
        }

        it('a slice position that is not a valid number, or a number of intermediate slices that is not an integer: throws with the name of the setting only, nothing is written', function() {
            let tpl = fill(rdTmp('slice'), { ...KP, fn: 'abc.dat' })
            let cases = []
            for (let v of ['0x10', 'secret-text', '1e400', '1e-400', 'Infinity', 'NaN', '1,5']) {
                cases.push([setSlice(tpl, 1, 'PRIMARYPOSITION', 'X', v), 'invalid SLICE1_PRIMARY_X: must be a valid number'])
                cases.push([setSlice(tpl, 2, 'STARTPOSITION', 'Y', v), 'invalid SLICE2_START_Y: must be a valid number'])
                cases.push([setSlice(tpl, 8, 'ENDPOSITION', 'Z', v), 'invalid SLICE8_END_Z: must be a valid number'])
            }
            for (let v of ['2.5', '1e-1', '0x10', 'secret-text', 'Infinity']) {
                cases.push([setSlice(tpl, 1, 'NUMINTERMEDIATESLICES', '', v), 'invalid SLICE1_NUMINTER: must be an integer'])
                cases.push([addNumInter(tpl, 3, v), 'invalid SLICE3_NUMINTER: must be an integer']) //範本無對應處者亦同
            }
            for (let [c, msg] of cases) {
                let fd = mkd()
                let fpIn = path.join(fd, 'in.lay')
                let fpOut = path.join(fd, 'out.lay')
                fs.writeFileSync(fpIn, c, 'utf8')
                fs.writeFileSync(fpOut, 'OLD', 'utf8')
                let logs = capture(() => {
                    assert.throws(() => convertLay(fpIn, 'abc.dat', 'slice', fpOut), isErr(msg))
                    assert.throws(() => parseSliceData(fpIn), isErr(msg))
                })
                assert.deepStrictEqual(logs, [])
                assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), 'OLD')
                assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'out.lay'])
                convertLay(fpIn, 'abc.dat', 'mesh', fpOut) //對照: 不用切片設定之類型不受影響
                assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), fill(rdTmp('mesh'), { ...KP, fn: 'abc.dat' }))
            }
        })

        it('valid slice values of any notation are carried over as they are written', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            let c = fill(rdTmp('slice'), { ...KP, fn: 'abc.dat' })
            for (let [name, ax, v] of [['PRIMARYPOSITION', 'X', '-1.00689E-020'], ['STARTPOSITION', 'Y', '203286.47130000001'], ['ENDPOSITION', 'Z', '.5'], ['NUMINTERMEDIATESLICES', '', '0']]) {
                c = setSlice(c, 1, name, ax, v)
            }
            fs.writeFileSync(fpIn, c, 'utf8')
            convertLay(fpIn, 'abc.dat', 'slice', fpOut)
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), c)
            let r = parseSliceData(fpIn)
            assert.deepStrictEqual([r.SLICE1_PRIMARY_X, r.SLICE1_START_Y, r.SLICE1_END_Z, r.SLICE1_NUMINTER], ['-1.00689E-020', '203286.47130000001', '.5', '0'])
        })

        it('missing settings and settings without a place are reported in one message, without the path of the source lay', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            let tpl = fill(rdTmp('slice'), { ...KP, fn: 'abc.dat' })
            //來源lay: 第1組之NUMINTERMEDIATESLICES改名(缺少), 第3組增列(範本無對應處)
            let c = tpl.replace('NUMINTERMEDIATESLICES', 'NUMINTERMEDIATESLICEX')
            assert.notStrictEqual(c, tpl)
            fs.writeFileSync(fpIn, addNumInter(c, 3, 9), 'utf8')
            let logs = capture(() => {
                convertLay(fpIn, 'abc.dat', 'slice', fpOut)
            })
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), tpl)
            assert.deepStrictEqual(logs, ['[convertLay] slice提醒: 來源lay缺少下列切片設定, 已沿用範本預設: SLICE1_NUMINTER; 來源lay之下列切片設定於範本無對應處, 未帶入輸出: SLICE3_NUMINTER'])
        })

    })

    describe('fpInLay and fpOutLay: checked before reading or writing anything', function() {

        let UNREADABLE = [ //非字串、空字串、含NUL、純空白
            [undefined, 'must be a non-empty string'],
            [null, 'must be a non-empty string'],
            ['', 'must be a non-empty string'],
            [5, 'must be a non-empty string'],
            [{}, 'must be a non-empty string'],
            [['a'], 'must be a non-empty string'],
            ['a\0b.lay', 'must not contain a NUL character'],
            ['   ', 'must be a non-blank string'],
        ]

        it('fpInLay', function() {
            for (let type of ['mesh', 'slice']) {
                let fd = mkd()
                let fpOut = path.join(fd, 'out.lay')
                fs.writeFileSync(fpOut, 'OLD', 'utf8')
                for (let [v, msg] of UNREADABLE) {
                    assert.throws(() => convertLay(v, 'abc.dat', type, fpOut), isErr(`invalid fpInLay: ${msg}`))
                }
                assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), 'OLD')
                assert.deepStrictEqual(fs.readdirSync(fd), ['out.lay'])
            }
        })

        it('fpOutLay', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            fs.writeFileSync(fpIn, 'no settings', 'utf8') //無法解析之來源lay: fpOutLay無效者須先於讀取來源lay即拋錯
            fs.mkdirSync(path.join(fd, 'sub'))
            let cases = [
                ...UNREADABLE,
                [path.join(fd, 'sub'), 'must be a file path'],
                [`${path.join(fd, 'new')}/`, 'must be a file path'],
                [`${path.join(fd, 'new')}\\`, 'must be a file path'],
            ]
            if (process.platform === 'win32') {
                for (let name of ['o.lay ', 'o.lay.', 'nul', 'con/o.lay']) {
                    cases.push([`${fd}/${name}`, 'must not contain a name that is reserved on Windows or ends with a dot or space'])
                }
                for (let c of ['<', '>', ':', '"', '|', '?', '*', '\t', '\n']) { //規則帳本R-LAY-02: 檔名與上層資料夾名各有其訊息
                    cases.push([`${fd}/o${c}1.lay`, 'must not contain a name with control characters or <>:"|?*'])
                    cases.push([`${fd}/s${c}1/o.lay`, 'must not contain a parent folder name with control characters or <>:"|?*'])
                }
            }
            for (let [v, msg] of cases) {
                assert.throws(() => convertLay(fpIn, 'abc.dat', 'mesh', v), isErr(`invalid fpOutLay: ${msg}`))
            }
            assert.throws(() => convertLay(fpIn, 'abc.dat', 'mesh', path.join(fd, 'out.lay')), /^Error: invalid XDETAIL_RANGEMIN: must be a valid number$/) //對照: fpOutLay有效時才輪到來源lay
            assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'sub'])
            assert.deepStrictEqual(fs.readdirSync(path.join(fd, 'sub')), [])
        })

        it('the four parameters are checked in the order they are given, before the source lay is read', function() {
            let fd = mkd()
            let fpNone = path.join(fd, 'not-exist.lay')
            let calls = 0
            let readFileSync = fs.readFileSync
            fs.readFileSync = function(...args) {
                calls++
                return readFileSync.apply(this, args)
            }
            try {
                assert.throws(() => convertLay('', '', '', ''), isErr('invalid fpInLay: must be a non-empty string'))
                assert.throws(() => convertLay('  ', '', '', ''), isErr('invalid fpInLay: must be a non-blank string'))
                assert.throws(() => convertLay(fpNone, '', '', ''), isErr('invalid fnInDat: must be a non-empty string'))
                assert.throws(() => convertLay(fpNone, 'a.dat', '', ''), isErr('invalid type: must be one of \'mesh\', \'hole\', \'slice\''))
                assert.throws(() => convertLay(fpNone, 'a.dat', 'mesh', ''), isErr('invalid fpOutLay: must be a non-empty string'))
                assert.throws(() => convertLay(fpNone, 'a.dat', 'mesh', path.join(fd, 'out.lay')), isErr('invalid fpInLay: must be an existing file'))
                assert.throws(() => convertLay(fd, 'a.dat', 'mesh', path.join(fd, 'out.lay')), isErr('invalid fpInLay: must be an existing file')) //資料夾
                assert.strictEqual(calls, 0)
                assert.deepStrictEqual(fs.readdirSync(fd), [])
                let fpIn = path.join(fd, 'in.lay')
                fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...KP, fn: 'x' }), 'utf8')
                calls = 0
                convertLay(fpIn, 'a.dat', 'mesh', path.join(fd, 'out.lay')) //對照: 皆有效時才讀檔, 計數有作用
                assert.ok(calls > 0)
            }
            finally {
                fs.readFileSync = readFileSync
            }
        })

    })

    describe('fpOutLay is replaced as a whole', function() {

        //mkIn, 建立來源lay與含舊內容之輸出檔
        let mkIn = () => {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...KP, fn: 'in.dat' }), 'utf8')
            fs.writeFileSync(fpOut, 'OLD CONTENT', 'utf8')
            return { fd, fpIn, fpOut }
        }

        //failWrite, 使寫入.lay或其暫存檔之writeFileSync於寫出前10字後拋出磁碟空間不足, 回傳fun之結果與命中次數
        let failWrite = (fd, fun) => {
            let writeFileSync = fs.writeFileSync
            let hits = 0
            fs.writeFileSync = function(fp, c, opt) {
                if (path.dirname(path.resolve(String(fp))) === fd) {
                    hits++
                    writeFileSync.call(this, fp, String(c).slice(0, 10), opt)
                    let err = new Error('ENOSPC: injected')
                    err.code = 'ENOSPC'
                    throw err
                }
                return writeFileSync.call(this, fp, c, opt)
            }
            try {
                fun()
            }
            finally {
                fs.writeFileSync = writeFileSync
            }
            return hits
        }

        it('a write that fails halfway keeps the old file and leaves no temporary file', function() {
            let { fd, fpIn, fpOut } = mkIn()
            let hits = failWrite(fd, () => {
                assert.throws(() => convertLay(fpIn, 'abc.dat', 'mesh', fpOut), (err) => {
                    assert.ok(err instanceof Error)
                    assert.strictEqual(err.code, 'ENOSPC')
                    assert.ok(!err.message.includes(fd), err.message) //訊息不含路徑
                    return true
                })
            })
            assert.strictEqual(hits, 1)
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), 'OLD CONTENT')
            assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'out.lay'])
        })

        it('the same file as fpInLay: converted in place; a failed write keeps the source lay', function() {
            for (let type of ['mesh', 'hole', 'slice']) {
                let fd = mkd()
                let fp = path.join(fd, 'a.lay')
                let c = fill(rdTmp(type), { ...KP, fn: 'in.dat' })
                fs.writeFileSync(fp, c, 'utf8')
                let hits = failWrite(fd, () => {
                    assert.throws(() => convertLay(fp, 'abc.dat', type, fp), (err) => err.code === 'ENOSPC')
                })
                assert.strictEqual(hits, 1)
                assert.strictEqual(fs.readFileSync(fp, 'utf8'), c, type)
                convertLay(fp, 'abc.dat', type, fp)
                assert.strictEqual(fs.readFileSync(fp, 'utf8'), fill(rdTmp(type), { ...KP, fn: 'abc.dat' }), type)
                assert.deepStrictEqual(fs.readdirSync(fd), ['a.lay'])
            }
        })

        it('an existing file is replaced, no temporary file is left; relative paths follow the working directory', function() {
            let { fd, fpIn, fpOut } = mkIn()
            let rel = (fp) => path.relative(process.cwd(), fp)
            convertLay(rel(fpIn), 'abc.dat', 'mesh', rel(fpOut))
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), fill(rdTmp('mesh'), { ...KP, fn: 'abc.dat' }))
            assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'out.lay'])
        })

        it('the folder of fpOutLay does not exist: throws, creates nothing', function() {
            let { fd, fpIn } = mkIn()
            assert.throws(() => convertLay(fpIn, 'abc.dat', 'mesh', path.join(fd, 'new', 'o.lay')), (err) => {
                assert.ok(err instanceof Error)
                assert.strictEqual(err.code, 'ENOENT')
                assert.strictEqual(err.message, 'invalid fpOutLay: must be in an existing folder')
                return true
            })
            assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'out.lay'])
        })

        it('the folder of fpOutLay is checked before the source lay is read: its message comes first also when the source has a problem', function() {
            let { fd, fpIn } = mkIn()
            let fpBad = path.join(fd, 'bad.lay')
            fs.writeFileSync(fpBad, 'no settings', 'utf8')
            let calls = 0
            let readFileSync = fs.readFileSync
            fs.readFileSync = function(...args) {
                calls++
                return readFileSync.apply(this, args)
            }
            try {
                for (let type of ['mesh', 'hole', 'slice']) {
                    for (let fpSrc of [fpBad, path.join(fd, 'none.lay'), fpIn]) { //無視角設定、不存在、有效
                        for (let [fpTar, code] of [[path.join(fd, 'new', 'o.lay'), 'ENOENT'], [path.join(fpIn, 'o.lay'), 'ENOTDIR']]) { //上層不存在、上層為檔案
                            assert.throws(() => convertLay(fpSrc, 'abc.dat', type, fpTar), (err) => {
                                assert.deepStrictEqual([err instanceof Error, err.message, err.code], [true, 'invalid fpOutLay: must be in an existing folder', code])
                                return true
                            })
                        }
                    }
                }
                assert.strictEqual(calls, 0)
                assert.throws(() => convertLay(fpBad, 'abc.dat', 'mesh', path.join(fd, 'o.lay')), isErr('invalid XDETAIL_RANGEMIN: must be a valid number')) //對照: 上層存在者才輪到來源lay
                assert.ok(calls > 0)
            }
            finally {
                fs.readFileSync = readFileSync
            }
            assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['bad.lay', 'in.lay', 'out.lay'])
        })

        //連結寫入其所指之檔, 故所指之位置之上層不存在者亦先於來源lay拒收(目錄連結可指向尚不存在之位置)
        it('fpOutLay is a link into a folder that does not exist: its message comes first also when the source has a problem', function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let { fd } = mkIn()
            let fpLink = path.join(fd, 'jn')
            fs.symlinkSync(path.join(fd, 'gone', 'o.lay'), fpLink, 'junction')
            try {
                assert.throws(() => convertLay(path.join(fd, 'none.lay'), 'abc.dat', 'mesh', fpLink), (err) => {
                    assert.deepStrictEqual([err instanceof Error, err.message, err.code], [true, 'invalid fpOutLay: must be in an existing folder', 'ENOENT'])
                    return true
                })
                assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'jn', 'out.lay'])
            }
            finally {
                fs.unlinkSync(fpLink) //只移除連結
            }
        })

        it('the folder of fpOutLay may be a link to a folder (junction)', function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let { fd, fpIn } = mkIn()
            let fdTar = path.join(fd, 'tar')
            let fdLink = path.join(fd, 'jn')
            fs.mkdirSync(fdTar)
            fs.symlinkSync(fdTar, fdLink, 'junction')
            try {
                convertLay(fpIn, 'abc.dat', 'mesh', path.join(fdLink, 'o.lay'))
                assert.deepStrictEqual(fs.readdirSync(fdTar), ['o.lay'])
            }
            finally {
                fs.rmdirSync(fdLink) //只移除連結
            }
        })

        it('a location that only the file functions of wsemi reject: throws an Error with their message', function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let { fd, fpIn } = mkIn()
            assert.throws(() => convertLay(fpIn, 'abc.dat', 'mesh', '\\\\.\\no-such-device\\o.lay'), isErr('invalid fpOutLay: must be a file path'))
            assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'out.lay'])
        })

        it('a link to a folder (junction): throws EISDIR, the link and the folder are untouched', function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let { fd, fpIn } = mkIn()
            let fdTar = path.join(fd, 'tar')
            let fpLink = path.join(fd, 'jn')
            fs.mkdirSync(fdTar)
            fs.symlinkSync(fdTar, fpLink, 'junction')
            try {
                assert.throws(() => convertLay(fpIn, 'abc.dat', 'mesh', fpLink), (err) => {
                    assert.ok(err instanceof Error)
                    assert.strictEqual(err.code, 'EISDIR')
                    assert.ok(!err.message.includes(fd), err.message)
                    return true
                })
                assert.ok(fs.lstatSync(fpLink).isSymbolicLink())
                assert.deepStrictEqual(fs.readdirSync(fdTar), [])
                assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['in.lay', 'jn', 'out.lay', 'tar'])
            }
            finally {
                fs.rmdirSync(fpLink) //只移除連結
            }
        })

        it('a link to a file stays a link, the file it points to is replaced', function() {
            let { fd, fpIn, fpOut } = mkIn()
            let fpLink = path.join(fd, 'link.lay')
            try {
                fs.symlinkSync(fpOut, fpLink, 'file')
            }
            catch (err) {
                this.skip() //本機無建立檔案符號連結之權限
            }
            convertLay(fpIn, 'abc.dat', 'mesh', fpLink)
            assert.ok(fs.lstatSync(fpLink).isSymbolicLink())
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), fill(rdTmp('mesh'), { ...KP, fn: 'abc.dat' }))
        })

    })

    describe('fnInDat', function() {

        it('is written as it is, also when it contains the special patterns of String.replace', function() {
            for (let type of ['mesh', 'hole', 'slice']) {
                for (let fn of ['a$&b.dat', 'a$$b.dat', 'a$`b.dat', '$<a>.dat', '$1.dat', '{PSIANGLE}', '資料 (1).dat', 'sub\\a.dat', 'abc.dat']) { //'abc.dat'為對照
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

        //範本第3行以引號括住資料集名稱, 名稱含引號或換行即破壞該行
        it('with a quote or a control character: throws before reading or writing anything', function() {
            let fd = mkd()
            let fpOut = path.join(fd, 'out.lay')
            for (let v of ['a\'b.dat', 'a"b.dat', '\'', '"', 'a\nb.dat', 'a\r\nb.dat', 'a.dat\n', 'a\tb.dat', 'a\0b.dat', 'a\x1fb.dat', 'a\x7fb.dat']) {
                assert.throws(() => convertLay(path.join(fd, 'not-exist.lay'), v, 'mesh', fpOut), isErr('invalid fnInDat: must be a single-line string without quotes or control characters'))
            }
            assert.deepStrictEqual(fs.readdirSync(fd), [])
        })

    })

    describe('type', function() {

        it('an unknown type throws before writing anything, the message does not repeat the value', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...KP, fn: 'x' }), 'utf8')
            for (let type of ['abc', '', undefined, null, 5, {}, ['mesh'], 'Mesh', 'toString']) {
                assert.throws(() => convertLay(fpIn, 'abc', type, fpOut), isErr('invalid type: must be one of \'mesh\', \'hole\', \'slice\''))
            }
            assert.ok(!fs.existsSync(fpOut))
        })

    })

    describe('the view settings of the source lay', function() {

        it('parseViewData returns the 19 values as strings without leading or trailing spaces', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...KP, fn: 'x' }), 'utf8')
            let r = parseViewData(fpIn)
            assert.deepStrictEqual(r, Object.fromEntries(Object.entries(KP).map(([k, v]) => [k, String(v)])))
        })

        it('a value that is not a valid number throws with the name of the setting only', function() {
            for (let v of ['secret-text', '0x10', '1e400', '1e-400', 'Infinity', 'NaN']) {
                let fd = mkd()
                let fpIn = path.join(fd, 'in.lay')
                let fpOut = path.join(fd, 'out.lay')
                for (let k of ['PSIANGLE', 'XDETAIL_RANGEMIN', 'VIEWWIDTH']) {
                    fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...KP, [k]: v, fn: 'x' }), 'utf8')
                    assert.throws(() => convertLay(fpIn, 'abc.dat', 'mesh', fpOut), isErr(`invalid ${k}: must be a valid number`))
                }
                assert.ok(!fs.existsSync(fpOut))
            }
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            fs.writeFileSync(fpIn, 'no settings', 'utf8')
            assert.throws(() => parseViewData(fpIn), isErr('invalid XDETAIL_RANGEMIN: must be a valid number')) //缺少設定
        })

        it('valid numbers of any notation are taken as they are written', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpOut = path.join(fd, 'out.lay')
            let kp = { ...KP, ALPHAANGLE: '-1.00689E-020', XDETAIL_RANGEMIN: '159817.88602534533', VIEWWIDTH: '.5' }
            fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...kp, fn: 'x' }), 'utf8')
            convertLay(fpIn, 'abc.dat', 'mesh', fpOut)
            assert.strictEqual(fs.readFileSync(fpOut, 'utf8'), fill(rdTmp('mesh'), { ...kp, fn: 'abc.dat' }))
        })

        it('a source lay that is a link to a file is read', function() {
            let fd = mkd()
            let fpIn = path.join(fd, 'in.lay')
            let fpLink = path.join(fd, 'jn')
            fs.writeFileSync(fpIn, fill(rdTmp('mesh'), { ...KP, fn: 'x' }), 'utf8')
            fs.mkdirSync(path.join(fd, 'tar'))
            fs.symlinkSync(path.join(fd, 'tar'), fpLink, 'junction')
            let lstatSync = fs.lstatSync
            let st = lstatSync(fpLink) //檔案符號連結須有權限才能建立, 以真實目錄連結之狀態作為來源lay本身之狀態
            fs.lstatSync = function(p, ...args) {
                return p === fpIn ? st : lstatSync.call(this, p, ...args)
            }
            try {
                assert.strictEqual(fs.lstatSync(fpIn).isSymbolicLink(), true)
                assert.strictEqual(parseViewData(fpIn).PSIANGLE, String(KP.PSIANGLE))
            }
            finally {
                fs.lstatSync = lstatSync
                fs.rmdirSync(fpLink) //只移除連結
            }
        })

        it('parseViewData and parseSliceData check fpLay before reading', function() {
            for (let fun of [parseViewData, parseSliceData]) {
                for (let v of [undefined, null, '', 5, {}]) {
                    assert.throws(() => fun(v), isErr('invalid fpLay: must be a non-empty string'))
                }
                assert.throws(() => fun('a\0b'), isErr('invalid fpLay: must not contain a NUL character'))
                assert.throws(() => fun('  '), isErr('invalid fpLay: must be a non-blank string'))
                assert.throws(() => fun(path.join(fdBase, 'not-exist.lay')), isErr('invalid fpLay: must be an existing file'))
            }
        })

    })

})
