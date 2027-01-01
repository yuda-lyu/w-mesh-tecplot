import fs from 'fs'
import path from 'path'
import cp from 'child_process'
import assert from 'assert'
import { mock } from 'node:test'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import execExportPng from '../src/execExportPng.mjs'
import { buildFakeTecplot } from './tools/fakeTecplot.mjs'


//spec(Gitea #148, 使用端提出):
//  S1 fpOut已存在時覆寫為新產出之png(不靜默保留舊圖); fpOut不存在時行為不變
//  S2 產出之png無法移至fpOut時throw, 訊息含`can not move exported png to fpOut`, 且暫存巨集與暫存png皆清除
//  S3 Tecplot未產出png時throw, 前綴維持`can not export fpOut[`, 若本次執行有寫cwd之batch.log則附其Err開頭之行
//  S4 暫存巨集與暫存png於失敗路徑(含Tecplot離開碼非0、逾時)亦清除
//規則帳本R-EXPNG-08～R-EXPNG-10:
//  全部輸入於建立暫存檔與執行Tecplot之前檢測(fpLay、fpOut、兩者不得為同一檔、opt、工作目錄), 訊息不回顯輸入值; opt.timeoutMs到期即結束Tecplot與其子行程


//測試之臨時檔, after刪除
let fdBase = path.resolve('./test/_tmp/api-execExportPng')

let pngWidth = (fp) => fs.readFileSync(fp).readUInt32BE(16) //IHDR之寬
let pngHeight = (fp) => fs.readFileSync(fp).readUInt32BE(20) //IHDR之高(替身以lay檔案位元組數填入, 可區分lay內容不同之輸出)

//驗證錯誤為Error且訊息以指定前綴開頭, 其內之原因只為wsemi之訊息文字(不論其以字串或Error回報, 不夾帶Error轉字串之「Error: 」)
let isErrWithPrefix = (prefix) => {
    return (err) => {
        assert.strict.equal(err instanceof Error, true)
        assert.strict.equal(err.message.startsWith(prefix), true, `message[${err.message}]`)
        assert.strict.equal(err.message.includes('Error: '), false, `message[${err.message}]`)
        return true
    }
}

//驗證錯誤為Error且訊息全文相同(檢測訊息只帶參數名與種類, 不回顯輸入值)
let isErrMsg = (msg) => {
    return (err) => {
        assert.strict.equal(err instanceof Error, true)
        assert.strict.equal(err.message, msg)
        return true
    }
}

//真實之setTimeout, 供換上假時鐘(mock.timers)之案等候真實行程
let realSetTimeout = setTimeout

//列出資料夾內殘留之暫存巨集(_tecplot_export_)、cwd暫存png(_tecplot_pic_)與fpOut同資料夾之暫存複本(_tecplot_out_)
let listTemp = (fd) => fs.readdirSync(fd).filter((v) => /^_tecplot_(pic|export|out)_/.test(v))

//是否為fpOut同資料夾之暫存複本
let isCopyName = (p) => path.basename(String(p)).startsWith('_tecplot_out_')

//故障注入: 於Node fs層(作業系統邊界)使符合isTarget之fs[name]呼叫失敗, 其餘呼叫照舊; execExportPng與wsemi皆走真實路徑, 只有該次系統呼叫之結果被改變
//  opt.after為true時先真實執行再拋錯(模擬複製到一半失敗而留下殘檔)
//  回傳還原函數, 其屬性hits為被注入失敗之呼叫引數陣列、calls為該方法全部呼叫之引數陣列(供斷言注入確實命中, 避免注入未命中而斷言仍因他故成立)
let injectFs = (name, isTarget, opt = {}) => {
    let orig = fs[name]
    let hits = []
    let calls = []
    fs[name] = function(...args) {
        calls.push(args)
        if (isTarget(...args)) {
            hits.push(args)
            if (opt.after) {
                orig.apply(this, args)
            }
            let err = new Error(`${opt.code || 'EIO'}: injected failure of fs.${name}`)
            err.code = opt.code || 'EIO'
            throw err
        }
        return orig.apply(this, args)
    }
    let restore = () => {
        fs[name] = orig
    }
    restore.hits = hits
    restore.calls = calls
    return restore
}

//模擬「他行程」之競爭: 於Node fs層之指定呼叫之前或之後執行一次真實之檔案操作, 不使任何呼叫失敗, 其後之結果全由真實檔案系統決定
//  與injectFs不同, 此處只改變檔案系統之狀態而不改變任何呼叫之結果, 故不依賴wsemi內部以statSync或lstatSync查詢、判斷與改名之先後等實作細節
//  names為觸發之fs方法名陣列(同一狀態查詢可能以statSync或lstatSync執行, 兩者皆列), isTarget為觸發呼叫之判定(只取第一次符合者), action為他行程之操作(只執行一次)
//  opt.when為'before'時先執行action再真實呼叫, 否則(預設'after')先真實呼叫再執行action
//  回傳還原函數, 其屬性state.fired為觸發次數(供斷言競爭確實發生)
let raceFs = (names, isTarget, action, opt = {}) => {
    let origs = {}
    let state = { fired: 0 }
    for (let name of names) {
        origs[name] = fs[name]
        fs[name] = function(...args) {
            if (state.fired === 0 && isTarget(...args)) {
                state.fired++
                if (opt.when === 'before') {
                    action()
                    return origs[name].apply(this, args)
                }
                let r = origs[name].apply(this, args)
                action()
                return r
            }
            return origs[name].apply(this, args)
        }
    }
    let restore = () => {
        for (let name of names) {
            fs[name] = origs[name]
        }
    }
    restore.state = state
    return restore
}

//載入時之真實unlinkSync, 供他行程之操作使用(raceFs可能已改寫fs.unlinkSync)
let realUnlinkSync = fs.unlinkSync

//設定環境變數並回傳還原函數
let setEnv = (kvs) => {
    let old = {}
    for (let k of Object.keys(kvs)) {
        old[k] = process.env[k]
        process.env[k] = kvs[k]
    }
    return () => {
        for (let k of Object.keys(old)) {
            if (old[k] === undefined) {
                delete process.env[k]
            }
            else {
                process.env[k] = old[k]
            }
        }
    }
}


describe('execExportPng', function() {

    after(function() {
        this.timeout(60000)
        //清除本檔之臨時資料夾, 上層test/_tmp為空時一併移除(非空則保留); 剛結束之子行程可能稍後才放開其工作目錄, 故重試
        fs.rmSync(fdBase, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        try {
            fs.rmdirSync(path.dirname(fdBase))
        }
        catch (err) {}
    })

    //以本機替代執行檔模擬Tecplot批次模式, 實跑execExportPng之spawn、改名、清除與batch.log擷取(不替身execExportPng之任何接縫); 非Windows或無csc.exe時略過
    describe('以替代執行檔模擬Tecplot', function() {

        let cwd0
        let fpExe
        let fdRun
        let fpLay
        let n = 0

        before(function() {
            this.timeout(60000)
            let fd = path.join(fdBase, 'fake')
            fs.rmSync(fd, { recursive: true, force: true })
            fs.mkdirSync(fd, { recursive: true })
            fpExe = buildFakeTecplot(fd)
            if (!fpExe) {
                this.skip()
            }
            cwd0 = process.cwd()
        })

        beforeEach(function() {
            //每案獨立之cwd(暫存巨集、暫存png與batch.log皆落在cwd)
            n++
            fdRun = path.join(fdBase, 'fake', `run${n}`)
            fs.mkdirSync(fdRun, { recursive: true })
            process.chdir(fdRun)
            fpLay = path.join(fdRun, 'in.lay')
            fs.writeFileSync(fpLay, 'dummy lay', 'utf8')
        })

        afterEach(function() {
            process.chdir(cwd0)
        })

        after(function() {
            this.timeout(60000)
            if (cwd0) {
                process.chdir(cwd0)
            }
            fs.rmSync(path.join(fdBase, 'fake'), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        })

        it('fpOut不存在時產出png(行為不變)', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fpOut = path.join(fdRun, 'sub', 'a.png') //連同不存在之上層資料夾
                let r = await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                assert.strict.equal(r, undefined) //spec S1: resolve undefined
                assert.strict.equal(pngWidth(fpOut), 200) //spec S1: 產出至fpOut
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4: 暫存已清
            }
            finally {
                restore()
            }
        })

        it('fpOut已存在時覆寫為新產出之png(同寬但lay內容改變)', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                let h1 = pngHeight(fpOut)
                assert.strict.equal(h1, fs.statSync(fpLay).size)
                fs.writeFileSync(fpLay, 'dummy lay with changed view settings', 'utf8') //改視角後重產至同名png(原使用情境)
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                assert.strict.equal(pngWidth(fpOut), 200)
                assert.strict.equal(pngHeight(fpOut), fs.statSync(fpLay).size) //spec S1; 修前: 改名失敗被忽略, 仍為舊圖且未拋錯
                assert.strict.notEqual(pngHeight(fpOut), h1)
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4
            }
            finally {
                restore()
            }
        })

        it('fpOut已存在時覆寫為新產出之png(不同寬)', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                assert.strict.equal(pngWidth(fpOut), 200)
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 })
                assert.strict.equal(pngWidth(fpOut), 300) //spec S1; 修前: 仍為200且未拋錯
            }
            finally {
                restore()
            }
        })

        it('fpLay與fpOut為相對路徑時, 傳給Tecplot之lay為絕對路徑, 且等待期間cwd改變不影響覆寫之目的檔', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let fdOther = path.join(fdBase, 'fake', `other${n}`)
            try {
                fs.mkdirSync(fdOther, { recursive: true })
                fs.writeFileSync(path.join(fdOther, 'rel.png'), 'B-original', 'utf8') //另一資料夾之同名檔不得被動到
                fs.writeFileSync(path.join(fdRun, 'rel.png'), 'A-old', 'utf8') //cwd下之舊檔應被覆寫
                let pm = execExportPng('./in.lay', './rel.png', { fpExe, widthPic: 200 }) //spec S1; 替身檢核傳入之lay為絕對路徑(否則離開碼3)
                process.chdir(fdOther) //execExportPng已spawn並停在await, 此時改cwd
                await pm
                process.chdir(fdRun)
                assert.strict.equal(pngWidth(path.join(fdRun, 'rel.png')), 200) //spec S1: 覆寫之目的檔為呼叫當時cwd下之檔
                assert.strict.equal(fs.readFileSync(path.join(fdOther, 'rel.png'), 'utf8'), 'B-original') //修前: 改cwd後之相對路徑指向他處
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4
                assert.strict.deepEqual(listTemp(fdOther), [])
            }
            finally {
                process.chdir(fdRun)
                restore()
            }
        })

        //規則帳本R-EXPNG-11: 相對路徑依呼叫當時之工作目錄解讀(fpLay、fpOut、opt.fpExe, 及工作目錄下之暫存檔與batch.log); 所執行者即為所檢測之檔
        //  NoDefaultCurrentDirectoryInExePath: Windows設有此環境變數時, 只給檔名之執行檔不在工作目錄尋找
        it('fpLay、fpOut與opt.fpExe皆為相對路徑時, 呼叫後立即改變工作目錄仍讀寫、執行原工作目錄之檔, 新工作目錄之同名檔不變', async function() {
            this.timeout(120000)
            let fpTool = path.join(cwd0, 'test', 'tools', 'runAfterChdir.mjs')
            let k = 0
            for (let [exe, noCwd] of [['tec.exe', false], ['tec.exe', true], ['bin\\tec.exe', true], [fpExe, true]]) { //末者為絕對路徑(對照)
                k++
                let env = { ...process.env, FAKE_TEC_MODE: 'png' }
                delete env.NoDefaultCurrentDirectoryInExePath
                if (noCwd) {
                    env.NoDefaultCurrentDirectoryInExePath = '1'
                }
                let fdA = path.join(fdRun, `a${k}`)
                let fdB = path.join(fdRun, `b${k}`)
                for (let fd of [fdA, fdB]) {
                    fs.mkdirSync(path.join(fd, 'bin'), { recursive: true })
                    fs.writeFileSync(path.join(fd, 'in.lay'), fd === fdA ? 'lay of A' : 'another lay of B', 'utf8') //兩夾之lay大小不同, 替身以其大小為圖高
                    for (let v of ['o.png', 'batch.log', 'tec.exe', 'bin/tec.exe']) {
                        fs.writeFileSync(path.join(fd, v), `old ${v}`, 'utf8') //B之tec.exe不可執行
                    }
                }
                for (let v of ['tec.exe', 'bin/tec.exe']) {
                    fs.copyFileSync(fpExe, path.join(fdA, v))
                }
                let snap = () => ['', 'bin'].map((v) => fs.readdirSync(path.join(fdB, v), { withFileTypes: true }).map((t) => [t.name, t.isFile() ? fs.readFileSync(path.join(fdB, v, t.name), 'utf8') : '']))
                let before = snap()
                let r = cp.spawnSync(process.execPath, [fpTool, fdA, fdB, 'execExportPng', JSON.stringify(['in.lay', './o.png', { fpExe: exe, widthPic: 200 }])], { env, windowsHide: true, encoding: 'utf8', timeout: 30000 })
                assert.strict.equal(r.status, 0, r.stderr)
                assert.strict.deepEqual(JSON.parse(r.stdout), { ok: true }, `${exe} ${noCwd}`) //修前: 只給檔名且設有該環境變數時為spawn[ENOENT]
                assert.strict.deepEqual([pngWidth(path.join(fdA, 'o.png')), pngHeight(path.join(fdA, 'o.png'))], [200, 'lay of A'.length])
                assert.strict.equal(fs.readFileSync(path.join(fdA, 'batch.log'), 'utf8'), 'Info: ok\r\n') //Tecplot之工作目錄為呼叫當時者
                assert.strict.deepEqual(fs.readdirSync(fdA).sort(), ['batch.log', 'bin', 'in.lay', 'o.png', 'tec.exe'])
                assert.strict.deepEqual(snap(), before)
            }
        })

        //以下各案之無效輸入皆須於建立暫存檔與執行Tecplot之前拒絕: 工作目錄之內容不變(替身執行過即有batch.log)

        it('fpOut為既有資料夾、或以分隔符結尾時, 於執行Tecplot之前throw, 不建立任何檔案', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fdOut = path.join(fdRun, 'isFolder.png')
                fs.mkdirSync(fdOut)
                let before = fs.readdirSync(fdRun)
                for (let v of [fdOut, `${fdOut}${path.sep}`, `${fdOut}/`, `${path.join(fdRun, 'newdir')}/`, `${path.join(fdRun, 'newdir')}\\`, './newdir/', '.', '..']) {
                    await assert.rejects(execExportPng(fpLay, v, { fpExe, widthPic: 200 }), isErrMsg('invalid fpOut: must be a file path'), v)
                }
                assert.strict.deepEqual(fs.readdirSync(fdRun), before)
                assert.strict.deepEqual(fs.readdirSync(fdOut), [])
            }
            finally {
                restore()
            }
        })

        it('fpLay或fpOut非有效路徑字串時, 於執行Tecplot之前throw', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let before = fs.readdirSync(fdRun)
                let cases = [
                    [undefined, 'must be a non-empty string'],
                    [null, 'must be a non-empty string'],
                    ['', 'must be a non-empty string'],
                    [5, 'must be a non-empty string'],
                    [{}, 'must be a non-empty string'],
                    ['a\0b', 'must not contain a NUL character'],
                    ['  ', 'must be a non-blank string'],
                ]
                for (let [v, msg] of cases) {
                    await assert.rejects(execExportPng(v, './a.png', { fpExe, widthPic: 200 }), isErrMsg(`invalid fpLay: ${msg}`))
                    await assert.rejects(execExportPng(fpLay, v, { fpExe, widthPic: 200 }), isErrMsg(`invalid fpOut: ${msg}`))
                }
                await assert.rejects(execExportPng('', '', { fpExe: '' }), isErrMsg('invalid fpLay: must be a non-empty string')) //檢測順序: fpLay、fpOut、opt
                await assert.rejects(execExportPng('  ', '', { fpExe: '' }), isErrMsg('invalid fpLay: must be a non-blank string'))
                await assert.rejects(execExportPng(fpLay, '', { fpExe: '' }), isErrMsg('invalid fpOut: must be a non-empty string'))
                for (let v of ['./none.lay', fdRun]) { //檔案不存在, 資料夾
                    await assert.rejects(execExportPng(v, './a.png', { fpExe, widthPic: 200 }), isErrMsg('invalid fpLay: must be an existing file'))
                }
                assert.strict.deepEqual(fs.readdirSync(fdRun), before)
            }
            finally {
                restore()
            }
        })

        it('fpOut與fpLay為同一檔(同路徑、大小寫不同、相對路徑、經目錄連結)時, 於執行Tecplot之前throw, lay內容不變', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let fpLink = path.join(fdRun, 'jn')
            try {
                let fdReal = path.join(fdRun, 'real')
                fs.mkdirSync(fdReal)
                let fpIn = path.join(fdReal, 'view.lay')
                fs.writeFileSync(fpIn, 'the source lay', 'utf8')
                fs.symlinkSync(fdReal, fpLink, 'junction')
                let before = fs.readdirSync(fdRun)
                for (let v of [fpIn, './real/view.lay', path.join(fdReal, 'sub', '..', 'view.lay'), path.join(fdReal, 'VIEW.LAY'), path.join(fpLink, 'view.lay')]) {
                    await assert.rejects(execExportPng(fpIn, v, { fpExe, widthPic: 200 }), isErrMsg('invalid fpOut: must not be the same file as fpLay'), v)
                    await assert.rejects(execExportPng(v, fpIn, { fpExe, widthPic: 200 }), isErrMsg('invalid fpOut: must not be the same file as fpLay'), v)
                }
                assert.strict.equal(fs.readFileSync(fpIn, 'utf8'), 'the source lay')
                assert.strict.deepEqual(fs.readdirSync(fdRun), before)
                assert.strict.deepEqual(fs.readdirSync(fdReal), ['view.lay'])

                //對照: 同資料夾之另一檔照常產出
                await execExportPng(fpIn, path.join(fpLink, 'view.png'), { fpExe, widthPic: 200 })
                assert.strict.equal(pngWidth(path.join(fdReal, 'view.png')), 200)
                assert.strict.equal(fs.readFileSync(fpIn, 'utf8'), 'the source lay')
            }
            finally {
                if (fs.existsSync(fpLink)) {
                    fs.rmdirSync(fpLink) //只移除連結
                }
                restore()
            }
        })

        it('opt.fpExe決定執行哪支程式: 未給取預設, 給了而無效或檔案不存在即throw, 不退回預設', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let before = fs.readdirSync(fdRun)
                for (let v of ['', 5, {}, true]) {
                    await assert.rejects(execExportPng(fpLay, './a.png', { fpExe: v }), isErrMsg('invalid opt.fpExe: must be a non-empty string'))
                }
                await assert.rejects(execExportPng(fpLay, './a.png', { fpExe: '  ' }), isErrMsg('invalid opt.fpExe: must be a non-blank string'))
                await assert.rejects(execExportPng(fpLay, './a.png', { fpExe: 'a\0b' }), isErrMsg('invalid opt.fpExe: must not contain a NUL character'))
                for (let v of [path.join(fdRun, 'none.exe'), fdRun]) {
                    await assert.rejects(execExportPng(fpLay, './a.png', { fpExe: v }), isErrMsg('invalid opt.fpExe: must be an existing file'))
                }
                for (let v of [5, 'abc', [], new Map()]) {
                    await assert.rejects(execExportPng(fpLay, './a.png', v), isErrMsg('invalid opt: must be a readable object'))
                }
                assert.strict.deepEqual(fs.readdirSync(fdRun), before)

                //未給(undefined、null、無opt)取預設位置: 以預設位置之存在與否造假, 斷言所查之路徑
                let asked = []
                let origs = { statSync: fs.statSync, lstatSync: fs.lstatSync }
                let isDef = (p) => String(p) === 'C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe'
                for (let k of Object.keys(origs)) {
                    fs[k] = function(p, ...args) {
                        if (isDef(p)) {
                            asked.push(String(p))
                            let err = new Error('ENOENT')
                            err.code = 'ENOENT'
                            throw err
                        }
                        return origs[k].call(this, p, ...args)
                    }
                }
                try {
                    for (let v of [undefined, {}, { fpExe: undefined }, { fpExe: null }]) {
                        asked.length = 0
                        await assert.rejects(execExportPng(fpLay, './a.png', v), isErrMsg('no Tecplot executable at the default location: give its location in opt.fpExe'))
                        assert.strict.equal(asked.length > 0, true)
                    }
                    //明確給了與預設相同之位置者為「給了而無效」
                    await assert.rejects(execExportPng(fpLay, './a.png', { fpExe: 'C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe' }), isErrMsg('invalid opt.fpExe: must be an existing file'))
                }
                finally {
                    Object.assign(fs, origs)
                }
                assert.strict.deepEqual(fs.readdirSync(fdRun), before)
            }
            finally {
                restore()
            }
        })

        it('opt.fpExe為指向執行檔之連結時照常執行; 指向資料夾之連結視為檔案不存在', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let fpLink = path.join(fdRun, 'jn')
            fs.mkdirSync(path.join(fdRun, 'tar'))
            fs.symlinkSync(path.join(fdRun, 'tar'), fpLink, 'junction')
            let lstatSync = fs.lstatSync
            let st = lstatSync(fpLink) //檔案符號連結須有權限才能建立, 以真實目錄連結之狀態作為執行檔本身之狀態(其所指之狀態照舊為真實之執行檔)
            fs.lstatSync = function(p, ...args) {
                return p === fpExe ? st : lstatSync.call(this, p, ...args)
            }
            try {
                assert.strict.equal(fs.lstatSync(fpExe).isSymbolicLink(), true)
                await execExportPng(fpLay, path.join(fdRun, 'a.png'), { fpExe, widthPic: 200 })
                assert.strict.equal(pngWidth(path.join(fdRun, 'a.png')), 200)
                await assert.rejects(execExportPng(fpLay, path.join(fdRun, 'b.png'), { fpExe: fpLink }), isErrMsg('invalid opt.fpExe: must be an existing file'))
                assert.strict.equal(fs.existsSync(path.join(fdRun, 'b.png')), false)
            }
            finally {
                fs.lstatSync = lstatSync
                fs.rmdirSync(fpLink) //只移除連結
                restore()
            }
        })

        it('三個暫存檔之名稱: 前綴不同、皆含行程編號與隨機碼、互不相同, 位於工作目錄與fpOut之資料夾, 成功後皆已清除', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let fdOut = path.join(fdRun, 'out')
            fs.mkdirSync(fdOut)
            let fps = []
            let origs = { writeFileSync: fs.writeFileSync, copyFileSync: fs.copyFileSync }
            fs.writeFileSync = function(fp, ...args) {
                fps.push(String(fp))
                return origs.writeFileSync.call(this, fp, ...args)
            }
            fs.copyFileSync = function(fpSrc, fpTar, ...args) {
                fps.push(String(fpSrc), String(fpTar))
                return origs.copyFileSync.call(this, fpSrc, fpTar, ...args)
            }
            try {
                await execExportPng(fpLay, path.join(fdOut, 'a.png'), { fpExe, widthPic: 200 })
            }
            finally {
                Object.assign(fs, origs)
                restore()
            }
            let ids = [['export', 'mcr', fdRun], ['pic', 'png', fdRun], ['out', 'png', fdOut]].map(([kind, ext, fd], i) => {
                assert.strict.equal(path.dirname(fps[i]), fd)
                let m = path.basename(fps[i]).match(new RegExp(`^_tecplot_${kind}_${process.pid}\\.([0-9A-Za-z]{8})\\.${ext}$`))
                assert.strict.notEqual(m, null, path.basename(fps[i]))
                return m[1]
            })
            assert.strict.equal(new Set(ids).size, 3) //各自取隨機碼
            assert.strict.equal(fps.length, 3)
            assert.strict.deepEqual(listTemp(fdRun), [])
            assert.strict.deepEqual(fs.readdirSync(fdOut), ['a.png'])
        })

        it('opt.widthPic: 正整數(含數字字串)寫入巨集, 其餘取預設1000', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fpOut = path.join(fdRun, 'a.png')
                for (let [v, w] of [[1, 1], [250, 250], ['300', 300], [' 200 ', 200], ['1e3', 1000], ['2e2', 200], [undefined, 1000], [null, 1000], [0, 1000], [-5, 1000], [200.5, 1000], ['0x10', 1000], ['abc', 1000], [NaN, 1000], [Infinity, 1000], [true, 1000], [{}, 1000]]) {
                    await execExportPng(fpLay, fpOut, { fpExe, widthPic: v })
                    assert.strict.equal(pngWidth(fpOut), w, String(v))
                }
            }
            finally {
                restore()
            }
        })

        it('巨集之內容: 第一列為opt.head(未給或無效取#!MC 1400), 寬度與暫存png路徑照寫', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let writeFileSync = fs.writeFileSync
            let mcrs = []
            fs.writeFileSync = function(fp, c, ...args) {
                if (path.basename(String(fp)).startsWith('_tecplot_export_')) {
                    mcrs.push(String(c))
                }
                return writeFileSync.call(this, fp, c, ...args)
            }
            try {
                for (let [head, line] of [[undefined, '#!MC 1400'], ['', '#!MC 1400'], [5, '#!MC 1400'], ['#!MC 1410', '#!MC 1410']]) {
                    mcrs.length = 0
                    await execExportPng(fpLay, path.join(fdRun, 'a.png'), { fpExe, head, widthPic: '200' })
                    assert.strict.equal(mcrs.length, 1)
                    let ls = mcrs[0].split('\n')
                    let fpTemp = ls[5].slice('$!EXPORTSETUP EXPORTFNAME = \''.length, -1)
                    assert.strict.equal(path.dirname(fpTemp), fdRun)
                    assert.strict.match(path.basename(fpTemp), /^_tecplot_pic_.+\.png$/)
                    assert.strict.deepEqual(ls, [
                        line,
                        '# Created by Tecplot',
                        '',
                        '$!EXPORTSETUP EXPORTFORMAT = PNG',
                        '$!EXPORTSETUP IMAGEWIDTH = 200',
                        `$!EXPORTSETUP EXPORTFNAME = '${fpTemp}'`,
                        '$!EXPORT',
                        '  EXPORTREGION = CURRENTFRAME',
                    ])
                }
            }
            finally {
                fs.writeFileSync = writeFileSync
                restore()
            }
        })

        it('opt.debug為true時, 無效之head、widthPic、timeoutMs與未宣告之鍵經opt.funLog提示(不含輸入值)', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                getOptReader.resetWarned() //同一行程同一鍵只提示一次
                let logs = []
                let opt = { fpExe, head: 5, widthPic: 'secret-text', timeoutMs: -1, timeout: 5, debug: true, funLog: (msg, info) => logs.push([msg, info]) }
                await execExportPng(fpLay, path.join(fdRun, 'a.png'), opt)
                let tag = 'w-mesh-tecplot execExportPng'
                assert.strict.deepEqual(logs, [
                    [`[${tag}] invalid opt.timeout: unknown option, ignored`, { fn: tag, reason: 'unknown', key: 'timeout' }],
                    [`[${tag}] invalid opt.head: must be a non-empty string, using default #!MC 1400`, { fn: tag, reason: 'invalid', key: 'head' }],
                    [`[${tag}] invalid opt.widthPic: must be an integer greater than 0, using default 1000`, { fn: tag, reason: 'invalid', key: 'widthPic' }],
                    [`[${tag}] invalid opt.timeoutMs: must be an integer from 1 to 2147483647, using default null`, { fn: tag, reason: 'invalid', key: 'timeoutMs' }],
                ])

                //timeoutMs恰在界外者皆提示, 恰在界內者不提示
                let msgTimeout = `[${tag}] invalid opt.timeoutMs: must be an integer from 1 to 2147483647, using default null`
                for (let [v, msgs] of [[0, [msgTimeout]], [2147483648, [msgTimeout]], [2147483647, []]]) {
                    getOptReader.resetWarned()
                    let ms = []
                    await execExportPng(fpLay, path.join(fdRun, 'a.png'), { fpExe, timeoutMs: v, debug: true, funLog: (msg) => ms.push(msg) })
                    assert.strict.deepEqual(ms, msgs, String(v))
                }

                //未給debug時不提示
                getOptReader.resetWarned()
                logs.length = 0
                delete opt.debug
                await execExportPng(fpLay, path.join(fdRun, 'a.png'), opt)
                assert.strict.deepEqual(logs, [])
            }
            finally {
                getOptReader.resetWarned()
                restore()
            }
        })

        //工作目錄之絕對路徑寫入巨集之單引號字串內, 含單引號者會使Tecplot讀錯位置
        it('工作目錄之路徑含單引號時, 於建立暫存檔與執行Tecplot之前throw, 訊息不含路徑', async function() {
            this.timeout(60000)
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fpTool = path.join(cwd0, 'test', 'tools', 'runExportPng.mjs')
                for (let [name, ok] of [['it\'s', false], ['up\'per/in', false], ['its (1) 中文', true]]) { //末者為對照
                    let fd = path.join(fdRun, name)
                    fs.mkdirSync(fd, { recursive: true })
                    let r = cp.spawnSync(process.execPath, [fpTool, fpLay, path.join(fdRun, 'q.png'), fpExe], { cwd: fd, windowsHide: true, encoding: 'utf8', timeout: 30000 })
                    assert.strict.equal(r.status, 0, r.stderr)
                    if (ok) {
                        assert.strict.deepEqual(JSON.parse(r.stdout), { ok: true })
                        assert.strict.equal(pngWidth(path.join(fdRun, 'q.png')), 200)
                        assert.strict.deepEqual(fs.readdirSync(fd), ['batch.log'])
                    }
                    else {
                        assert.strict.deepEqual(JSON.parse(r.stdout), { ok: false, isErr: true, message: 'invalid working directory: must not contain a single quote or control characters' })
                        assert.strict.deepEqual(fs.readdirSync(fd), [])
                        assert.strict.equal(fs.existsSync(path.join(fdRun, 'q.png')), false)
                    }
                }
            }
            finally {
                restore()
            }
        })

        //opt.timeoutMs: 以替身模擬不結束之Tecplot(另起一個子行程並持續開著半份之暫存png)

        //waitFor, 以真實計時器等候條件成立, 回傳是否於期限內成立
        let waitFor = async(fun, ms) => {
            let tEnd = Date.now() + ms
            while (!fun()) {
                if (Date.now() > tEnd) {
                    return false
                }
                await new Promise((resolve) => realSetTimeout(resolve, 20))
            }
            return true
        }

        //isReleased, 替身持有之鎖檔是否已放開(行程已結束)
        let isReleased = (fp) => {
            try {
                fs.closeSync(fs.openSync(fp, 'r+'))
                return true
            }
            catch (err) {
                return false
            }
        }

        it('opt.timeoutMs到期時結束Tecplot與其子行程, 清除暫存檔後以固定訊息throw, 既有fpOut不動; 到期之前不受影響', async function() {
            this.timeout(120000)
            let fdHang = path.join(fdRun, 'hang')
            let fpStop = path.join(fdRun, 'stop.flag')
            fs.mkdirSync(fdHang)
            let restore = setEnv({ FAKE_TEC_MODE: 'hang', FAKE_TEC_HANG: fdHang, FAKE_TEC_STOP: fpStop })
            let locks = ['parent.lock', 'child.lock'].map((v) => path.join(fdHang, v))
            let fpOut = path.join(fdRun, 'a.png')
            fs.writeFileSync(fpOut, 'OLD', 'utf8')
            let r = null
            let pm = null
            mock.timers.enable({ apis: ['setTimeout'] }) //時限本身以假時鐘推進, 不受機器快慢影響; 行程、鎖檔與等候皆為真實
            try {
                pm = execExportPng(fpLay, fpOut, { fpExe, widthPic: 200, timeoutMs: 600000 })
                    .then(() => ({ ok: true }), (err) => ({ ok: false, err }))
                    .then((v) => {
                        r = v
                    })
                assert.strict.equal(await waitFor(() => locks.every((v) => fs.existsSync(v)), 30000), true) //兩行程皆已就緒
                assert.strict.deepEqual(locks.map(isReleased), [false, false])
                assert.strict.equal(listTemp(fdRun).length, 2) //暫存巨集與寫了一半之暫存png
                mock.timers.tick(599999)
                await waitFor(() => r !== null, 300)
                assert.strict.equal(r, null) //未到期
                assert.strict.deepEqual(locks.map(isReleased), [false, false])
                mock.timers.tick(1)
                assert.strict.equal(await waitFor(() => r !== null, 30000), true)
                assert.strict.equal(r.ok, false)
                assert.strict.equal(r.err instanceof Error, true)
                assert.strict.equal(r.err.message, 'Tecplot did not finish within opt.timeoutMs')
                assert.strict.equal(r.err.code, 'ETIMEDOUT')
                assert.strict.equal(await waitFor(() => locks.every(isReleased), 10000), true) //兩行程皆已結束
                assert.strict.deepEqual(listTemp(fdRun), [])
                assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), 'OLD')
            }
            finally {
                mock.timers.reset()
                fs.writeFileSync(fpStop, '', 'utf8') //未被結束者(案失敗時)由此離開
                await pm
                await waitFor(() => locks.every((v) => !fs.existsSync(v) || isReleased(v)), 30000)
                restore()
            }
        })

        it('未給opt.timeoutMs或給了無效值時不限時間', async function() {
            this.timeout(180000)
            for (let v of [undefined, null, 0, -1, 1.5, '0x10', 2147483648, Infinity, NaN, true]) {
                let fdHang = path.join(fdRun, `hang_${String(v)}`)
                let fpStop = path.join(fdHang, 'stop.flag')
                fs.mkdirSync(fdHang)
                let restore = setEnv({ FAKE_TEC_MODE: 'hang', FAKE_TEC_HANG: fdHang, FAKE_TEC_STOP: fpStop })
                let fpOut = path.join(fdRun, 'a.png')
                let r = null
                let pm = null
                mock.timers.enable({ apis: ['setTimeout'] })
                try {
                    pm = execExportPng(fpLay, fpOut, { fpExe, widthPic: 200, timeoutMs: v })
                        .then(() => ({ ok: true }), (err) => ({ ok: false, err }))
                        .then((t) => {
                            r = t
                        })
                    assert.strict.equal(await waitFor(() => fs.existsSync(path.join(fdHang, 'child.lock')), 30000), true)
                    mock.timers.tick(2147483647)
                    assert.strict.equal(isReleased(path.join(fdHang, 'child.lock')), false)
                    fs.writeFileSync(fpStop, '', 'utf8') //放行後照常產出
                    assert.strict.equal(await waitFor(() => r !== null, 30000), true)
                    assert.strict.deepEqual(r, { ok: true }, String(v))
                    assert.strict.equal(pngWidth(fpOut), 200)
                    assert.strict.deepEqual(listTemp(fdRun), [])
                }
                finally {
                    mock.timers.reset()
                    fs.writeFileSync(fpStop, '', 'utf8')
                    await pm
                    restore()
                }
            }
        })

        it('opt.timeoutMs以真實計時器到期(數字字串亦可), 於期限內結束者照常產出', async function() {
            this.timeout(60000)
            let fdHang = path.join(fdRun, 'hang')
            let fpStop = path.join(fdRun, 'stop.flag')
            fs.mkdirSync(fdHang)
            let restore = setEnv({ FAKE_TEC_MODE: 'hang', FAKE_TEC_HANG: fdHang, FAKE_TEC_STOP: fpStop })
            let guard = realSetTimeout(() => fs.writeFileSync(fpStop, '', 'utf8'), 20000) //時限未生效時放行替身, 使本案以斷言失敗結束而非懸置
            try {
                for (let v of [1, '1']) { //下界
                    await assert.rejects(execExportPng(fpLay, './a.png', { fpExe, timeoutMs: v }), (err) => {
                        isErrMsg('Tecplot did not finish within opt.timeoutMs')(err)
                        assert.strict.equal(err.code, 'ETIMEDOUT')
                        return true
                    })
                    assert.strict.deepEqual(listTemp(fdRun), [])
                }
                process.env.FAKE_TEC_MODE = 'png'
                await execExportPng(fpLay, './a.png', { fpExe, widthPic: 200, timeoutMs: 2147483647 }) //上界
                assert.strict.equal(pngWidth('./a.png'), 200)
                process.env.FAKE_TEC_MODE = 'exit1'
                await assert.rejects(execExportPng(fpLay, './a.png', { fpExe, timeoutMs: 60000 }), (err) => err === 'code[1]:\nfake tecplot failed\r\n') //期限內失敗者照原樣
            }
            finally {
                clearTimeout(guard)
                fs.writeFileSync(fpStop, '', 'utf8')
                restore()
            }
        })

        it('舊fpOut被其他程式鎖住無法覆寫時throw並清暫存且舊檔內容不變', async function() {
            this.timeout(30000)
            let fpOut = path.join(fdRun, 'locked.png')
            let fpStop = path.join(fdRun, 'stop.flag')
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let holder = null
            let pmHolder = null
            try {

                //舊圖(寬200)
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                assert.strict.equal(pngWidth(fpOut), 200)

                //另起一個行程以FileShare.None鎖住舊圖, 等其stdout印出locked(以事件同步, 不以延時)
                holder = cp.spawn(fpExe, [], {
                    windowsHide: true,
                    env: { ...process.env, FAKE_TEC_MODE: 'hold', FAKE_TEC_HOLD: fpOut, FAKE_TEC_STOP: fpStop },
                })
                pmHolder = new Promise((resolve) => {
                    holder.on('close', resolve)
                })
                await new Promise((resolve, reject) => {
                    holder.on('error', reject)
                    holder.on('close', () => {
                        reject(new Error('holder exited before locking fpOut'))
                    })
                    holder.stdout.on('data', (d) => {
                        if (String(d).indexOf('locked') >= 0) {
                            resolve()
                        }
                    })
                })

                //鎖住時重產至同名: spec S2
                await assert.rejects(
                    execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }),
                    (err) => {
                        isErrWithPrefix(`can not move exported png to fpOut[${fpOut}]: `)(err) //修前: 回報成功; 訊息帶呼叫端給定之fpOut
                        assert.strict.equal(err.message.indexOf('can not overwrite existing file') > 0, true)
                        return true
                    }
                )
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S2, S4

                //解除鎖定後, 舊檔內容仍為寬200(取代失敗時舊檔未被破壞)
                fs.writeFileSync(fpStop, '', 'utf8')
                await pmHolder
                pmHolder = null
                assert.strict.equal(pngWidth(fpOut), 200)

                //解除鎖定後可再覆寫
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 })
                assert.strict.equal(pngWidth(fpOut), 300)

            }
            finally {
                restore()
                fs.writeFileSync(fpStop, '', 'utf8')
                if (pmHolder) {
                    await pmHolder
                }
            }
        })

        it('步驟1複製失敗(含複製到一半留下殘檔)時throw, 舊fpOut不動, 暫存複本清除', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                restoreFs = injectFs('copyFileSync', (src, tar) => isCopyName(tar), { after: true })
                await assert.rejects(
                    execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }),
                    (err) => {
                        isErrWithPrefix('can not move exported png to fpOut[')(err) //裁定1: 複製失敗即throw
                        assert.strict.match(err.message, /: can not copy exported png to \[[^\]]+\]: operation failed \(code EIO\)$/)
                        return true
                    }
                )
                assert.strict.equal(restoreFs.hits.length, 1) //注入確實命中一次, 目的為fpOut同資料夾之暫存複本
                assert.strict.equal(path.dirname(restoreFs.hits[0][1]), fdRun)
                assert.strict.equal(isCopyName(restoreFs.hits[0][1]), true)
                restoreFs()
                restoreFs = null
                assert.strict.equal(pngWidth(fpOut), 200) //裁定1: 舊fpOut不動
                assert.strict.deepEqual(listTemp(fdRun), []) //裁定1: 殘檔與暫存複本皆清除
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('Windows上fpOut之任一層名稱以點或空白結尾、為保留名、或含控制字元或<>:"|?*時, 於執行Tecplot與取代舊檔之前throw, 既存之此類舊檔不動', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let fpOld = `${fdRun}${path.sep}odd.`
            try {
                fs.writeFileSync(fpOld, 'old', 'utf8') //Node可寫出此類名稱, 為舊版所留之檔
                let before = fs.readdirSync(fdRun)
                let cases = ['odd.', 'odd ', 'nul', 'COM1', 'sub.\\a.png', 'nul/a.png'].map((name) => [name, 'must not contain a name that is reserved on Windows or ends with a dot or space'])
                for (let c of ['<', '>', ':', '"', '|', '?', '*', '\t', '\n']) { //規則帳本R-EXPNG-08: 檔名與上層資料夾名各有其訊息
                    cases.push([`a${c}b.png`, 'must not contain a name with control characters or <>:"|?*'])
                    cases.push([`s${c}b/a.png`, 'must not contain a parent folder name with control characters or <>:"|?*'])
                }
                for (let [name, msg] of cases) {
                    await assert.rejects(
                        execExportPng(fpLay, `${fdRun}${path.sep}${name}`, { fpExe, widthPic: 200 }),
                        (err) => {
                            isErrWithPrefix('invalid fpOut: ')(err)
                            assert.strict.equal(err.message, `invalid fpOut: ${msg}`, name)
                            return true
                        }
                    )
                }
                assert.strict.deepEqual(fs.readdirSync(fdRun), before) //無batch.log: Tecplot未執行; 無暫存複本
                assert.strict.equal(fs.readFileSync(fpOld, 'utf8'), 'old')
            }
            finally {
                if (fs.existsSync(fpOld)) {
                    fs.unlinkSync(fpOld) //rmSync不保證刪得掉尾端為點之名稱
                }
                restore()
            }
        })

        it('保留名帶副檔名(nul.png)之fpOut照常產出', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fpOut = path.join(fdRun, 'nul.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                assert.strict.equal(pngWidth(fpOut), 200)
                assert.strict.deepEqual(listTemp(fdRun), [])
            }
            finally {
                restore()
            }
        })

        it('fpOut之上層路徑為檔案而無法複製時throw(不靜默成功)', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            try {
                let fpFile = path.join(fdRun, 'notFolder')
                fs.writeFileSync(fpFile, 'x', 'utf8')
                await assert.rejects(
                    execExportPng(fpLay, path.join(fpFile, 'a.png'), { fpExe, widthPic: 200 }),
                    isErrWithPrefix('can not move exported png to fpOut[') //裁定1: 複製失敗即throw
                )
                assert.strict.equal(fs.readFileSync(fpFile, 'utf8'), 'x')
                assert.strict.deepEqual(listTemp(fdRun), [])
            }
            finally {
                restore()
            }
        })

        //規則帳本R-EXPNG-01步驟2: 以一次改名取代舊檔, 不先刪除舊檔, 故取代失敗時舊檔之內容不失

        it('取代舊檔之改名失敗時throw: 舊fpOut之內容不變, 暫存複本清除', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                let before = fs.readdirSync(fdRun)
                restoreFs = injectFs('renameSync', (fpOld) => isCopyName(fpOld)) //只讓「暫存複本→fpOut」之改名失敗(非占用類)
                await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }), isErrMsg(`can not move exported png to fpOut[${fpOut}]: can not overwrite existing file: operation failed (code EIO)`))
                let hits = restoreFs.hits
                restoreFs()
                restoreFs = null
                assert.strict.equal(hits.length, 1) //注入確實命中一次: 同資料夾內暫存複本→fpOut
                assert.strict.equal(path.dirname(hits[0][0]), fdRun)
                assert.strict.equal(hits[0][1], fpOut)
                assert.strict.equal(pngWidth(fpOut), 200) //修前: 舊檔已先刪除, fpOut不存在
                assert.strict.deepEqual(fs.readdirSync(fdRun), before) //無任何殘留
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('舊fpOut持續被占用(改名一律回EBUSY、EPERM、EACCES)時throw: 舊fpOut之內容不變, 暫存複本清除', async function() {
            this.timeout(60000)
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                let before = fs.readdirSync(fdRun)
                for (let code of ['EBUSY', 'EPERM', 'EACCES']) {
                    restoreFs = injectFs('renameSync', (fpOld, fpNew) => fpOld === fpOut || fpNew === fpOut, { code }) //涉及fpOut之改名皆失敗(取代、移開)
                    await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }), isErrMsg(`can not move exported png to fpOut[${fpOut}]: can not overwrite existing file: operation failed (code ${code})`))
                    assert.strict.equal(restoreFs.hits.length > 1, true) //注入確實命中, 且重試過
                    restoreFs()
                    restoreFs = null
                    assert.strict.equal(pngWidth(fpOut), 200, code) //修前: 舊檔已先刪除, fpOut不存在
                    assert.strict.deepEqual(fs.readdirSync(fdRun), before, code)
                }
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('舊fpOut短暫被占用(前2次改名回EBUSY)時重試後取代', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                let before = fs.readdirSync(fdRun)
                let k = 0
                restoreFs = injectFs('renameSync', (fpOld) => isCopyName(fpOld) && k++ < 2, { code: 'EBUSY' })
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }) //修前: 不重試, 第1次失敗即throw而舊檔已失
                assert.strict.equal(restoreFs.hits.length, 2)
                restoreFs()
                restoreFs = null
                assert.strict.equal(pngWidth(fpOut), 300)
                assert.strict.deepEqual(fs.readdirSync(fdRun), before)
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('舊fpOut為唯讀、或被其他程式以允許刪除之方式開著時仍可覆寫, 不留移開之舊檔', async function() {
            this.timeout(60000)
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let fh = null
            try {
                for (let kind of ['readonly', 'open']) { //直接取代於此兩種情形回EPERM, 須走「移開→就位→刪除」
                    let fd = path.join(fdRun, kind)
                    let fpOut = path.join(fd, 'a.png')
                    await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                    if (kind === 'readonly') {
                        fs.chmodSync(fpOut, 0o444)
                    }
                    else {
                        fh = fs.openSync(fpOut, 'r') //Node開檔即允許其他程式刪除
                    }
                    await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 })
                    if (fh !== null) {
                        fs.closeSync(fh)
                        fh = null
                    }
                    assert.strict.equal(pngWidth(fpOut), 300, kind)
                    assert.strict.deepEqual(fs.readdirSync(fd), ['a.png'], kind)
                }
            }
            finally {
                if (fh !== null) {
                    fs.closeSync(fh)
                }
                restore()
            }
        })

        it('舊fpOut移開後新圖無法就位、亦無法移回時, 舊檔保留於移開處並於訊息寫明其路徑, 暫存複本清除', async function() {
            this.timeout(60000)
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fd = path.join(fdRun, 'out')
                let fpOut = path.join(fd, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                restoreFs = injectFs('renameSync', (fpOld, fpNew) => fpNew === fpOut, { code: 'EPERM' }) //就位與移回皆失敗, 只有移開成功
                let msg = ''
                await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }), (err) => {
                    isErrWithPrefix(`can not move exported png to fpOut[${fpOut}]: `)(err)
                    msg = err.message
                    return true
                })
                restoreFs()
                restoreFs = null
                let m = msg.match(/\]: operation failed \(code EPERM\); the old file is kept at \[(.+)\]$/)
                assert.strict.notEqual(m, null, `message[${msg}]`)
                assert.strict.equal(path.dirname(m[1]), fd)
                assert.strict.equal(pngWidth(m[1]), 200) //保留者為舊檔
                assert.strict.deepEqual(fs.readdirSync(fd), [path.basename(m[1])])
                assert.strict.deepEqual(listTemp(fdRun), [])
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('改名失敗而fpOut原不存在時, 不留暫存複本', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = injectFs('renameSync', (fpOld) => isCopyName(fpOld))
            try {
                let fpOut = path.join(fdRun, 'b.png')
                await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 }), isErrMsg(`can not move exported png to fpOut[${fpOut}]: operation failed (code EIO)`)) //無舊檔, 不寫「無法覆寫既有檔」
                assert.strict.equal(restoreFs.hits.length, 1) //注入確實命中一次
                assert.strict.equal(fs.existsSync(fpOut), false)
                assert.strict.deepEqual(listTemp(fdRun), []) //裁定1: 暫存複本清除
            }
            finally {
                restoreFs()
                restore()
            }
        })

        //步驟2取代fpOut時之競爭: 他行程於查詢fpOut狀態前後移走或換掉fpOut, 或該狀態查詢本身失敗; 不論wsemi以何種狀態查詢(stat或lstat)、查詢幾次, 皆不得外洩原始錯誤(須帶搬移前綴)或殘留暫存複本
        //  以真實檔案操作(raceFs)製造競爭, 不以替身使狀態查詢謊報結果
        //  執行Tecplot之前亦查fpOut之狀態(檢測), 故以暫存複本已存在(hasCopy)限定為步驟2之查詢

        //hasCopy, 暫存複本是否已寫出(即已進入步驟2)
        let hasCopy = () => listTemp(fdRun).some(isCopyName)

        it('步驟2查詢fpOut狀態後, fpOut被他行程移走(真實移除): 不外洩原始錯誤, 新圖就位, 暫存複本不殘留', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                restoreFs = raceFs(['statSync', 'lstatSync'], (p) => String(p) === fpOut && hasCopy(), () => realUnlinkSync(fpOut)) //步驟2第一次查詢fpOut狀態而回報為檔案後, 他行程將其移走
                let r = await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 })
                assert.strict.equal(restoreFs.state.fired, 1) //競爭確實發生
                restoreFs()
                restoreFs = null
                assert.strict.equal(r, undefined) //spec S1: fpOut已不存在時行為不變, 產出至fpOut
                assert.strict.equal(pngWidth(fpOut), 300) //新圖就位(舊檔已被他行程移走)
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4: 暫存複本清除
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('步驟2改名取代之前, 舊檔被他行程移走(真實移除): 新圖就位, 暫存複本不殘留', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                restoreFs = raceFs(['renameSync'], (fpOld) => isCopyName(fpOld), () => realUnlinkSync(fpOut), { when: 'before' }) //改名之系統呼叫前, 他行程已將舊檔移走
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 })
                assert.strict.equal(restoreFs.state.fired, 1) //競爭確實發生
                restoreFs()
                restoreFs = null
                assert.strict.equal(pngWidth(fpOut), 300) //spec S1: fpOut已不存在時行為不變, 產出至fpOut
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4: 暫存複本清除
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('步驟1複製後、步驟2之前fpOut被他行程換成資料夾(真實操作): 以搬移前綴throw, 該資料夾不動、暫存複本清除', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                restoreFs = raceFs(['copyFileSync'], (src, tar) => isCopyName(tar), () => {
                    realUnlinkSync(fpOut) //他行程於暫存複本寫好後, 將舊檔換成同名資料夾
                    fs.mkdirSync(fpOut)
                })
                await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }), isErrMsg(`can not move exported png to fpOut[${fpOut}]: invalid fpNew: must be a file or not exist`)) //spec S2; 資料夾非可覆寫之檔, 不移開亦不取代
                assert.strict.equal(restoreFs.state.fired, 1) //競爭確實發生
                restoreFs()
                restoreFs = null
                assert.strict.equal(fs.statSync(fpOut).isDirectory(), true) //他行程換上之資料夾不動
                assert.strict.deepEqual(fs.readdirSync(fpOut), [])
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S2: 暫存複本清除
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('步驟2查詢fpOut狀態時拋ENOENT以外之錯誤(lstat回EPERM而stat可取得): 不當成不存在而取代, 以搬移前綴throw, 舊檔不動, 暫存複本不殘留', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreFs = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                restoreFs = injectFs('lstatSync', (p) => String(p) === fpOut && hasCopy(), { code: 'EPERM' }) //作業系統層之狀態查詢失敗(非不存在), 舊檔實際仍在
                await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }), isErrMsg(`can not move exported png to fpOut[${fpOut}]: can not overwrite existing file: operation failed (code EPERM)`)) //spec S2: 帶搬移前綴, 不外洩原始之EPERM訊息
                assert.strict.equal(restoreFs.hits.length >= 1, true) //注入確實命中
                restoreFs()
                restoreFs = null
                assert.strict.equal(pngWidth(fpOut), 200) //舊檔不動
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S2, S4: 暫存複本清除
            }
            finally {
                if (restoreFs) {
                    restoreFs()
                }
                restore()
            }
        })

        it('取代失敗而暫存複本亦無法清除時, 訊息寫明暫存複本之路徑與原因, 舊fpOut之內容不變', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreRename = null
            let restoreUnlink = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
                restoreRename = injectFs('renameSync', (fpOld) => isCopyName(fpOld))
                restoreUnlink = injectFs('unlinkSync', (p) => isCopyName(p))
                let msg = ''
                await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }), (err) => {
                    isErrWithPrefix(`can not move exported png to fpOut[${fpOut}]: can not overwrite existing file: operation failed (code EIO); the temporary copy [`)(err)
                    msg = err.message
                    return true
                })
                restoreRename()
                restoreRename = null
                restoreUnlink()
                restoreUnlink = null
                let m = msg.match(/; the temporary copy \[(.+)\] could not be removed: operation failed \(code EIO\)$/)
                assert.strict.notEqual(m, null, `message[${msg}]`)
                assert.strict.equal(pngWidth(m[1]), 300) //訊息所指之殘留確實存在
                assert.strict.equal(pngWidth(fpOut), 200)
                assert.strict.deepEqual(listTemp(fdRun), [path.basename(m[1])])
            }
            finally {
                if (restoreRename) {
                    restoreRename()
                }
                if (restoreUnlink) {
                    restoreUnlink()
                }
                restore()
            }
        })

        it('暫存複本無法清除時, 訊息寫明其路徑與原因', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let restoreCopy = null
            let restoreUnlink = null
            try {
                let fpOut = path.join(fdRun, 'a.png')
                restoreCopy = injectFs('copyFileSync', (src, tar) => isCopyName(tar), { after: true }) //複製到一半失敗而留下殘檔
                restoreUnlink = injectFs('unlinkSync', (p) => isCopyName(p)) //且該殘檔無法刪除
                let msg = ''
                await assert.rejects(
                    execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 }),
                    (err) => {
                        isErrWithPrefix('can not move exported png to fpOut[')(err)
                        msg = err.message
                        return true
                    }
                )
                assert.strict.equal(restoreCopy.hits.length, 1)
                assert.strict.equal(restoreUnlink.hits.length >= 1, true)
                restoreCopy()
                restoreCopy = null
                restoreUnlink()
                restoreUnlink = null
                let m = msg.match(/the temporary copy \[(.+)\] could not be removed: operation failed \(code EIO\)$/)
                assert.strict.notEqual(m, null, `message[${msg}]`)
                assert.strict.equal(fs.existsSync(m[1]), true) //訊息所指之殘留確實存在
                assert.strict.deepEqual(listTemp(fdRun), [path.basename(m[1])]) //cwd暫存已清, 只剩該殘留
            }
            finally {
                if (restoreCopy) {
                    restoreCopy()
                }
                if (restoreUnlink) {
                    restoreUnlink()
                }
                restore()
            }
        })

        it('fpOut與cwd不同磁碟時(模擬renameSync僅同資料夾可用)仍可覆寫fpOut', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'png' })
            let fdOut = path.join(fdBase, 'fake', `outdir${n}`)
            let restoreFs = injectFs('renameSync', (fpOld, fpNew) => path.dirname(path.resolve(fpOld)) !== path.dirname(path.resolve(fpNew)), { code: 'EXDEV' })
            try {
                fs.mkdirSync(fdOut, { recursive: true })
                let fpOut = path.join(fdOut, 'a.png')
                fs.writeFileSync(fpOut, 'old image', 'utf8')
                await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 }) //修前: 先刪舊檔再改名失敗(EXDEV), 舊檔已失
                assert.strict.equal(pngWidth(fpOut), 300) //裁定1: 以複製再同資料夾改名, 可跨磁碟
                assert.strict.equal(restoreFs.hits.length, 0) //未嘗試任何跨資料夾改名
                assert.strict.equal(restoreFs.calls.length, 1) //只有一次改名: 同資料夾內暫存複本→fpOut
                assert.strict.equal(path.dirname(restoreFs.calls[0][0]), fdOut)
                assert.strict.equal(restoreFs.calls[0][1], fpOut)
                assert.strict.deepEqual(listTemp(fdRun), [])
                assert.strict.deepEqual(listTemp(fdOut), [])
            }
            finally {
                restoreFs()
                restore()
            }
        })

        it('同一cwd同時執行多個execExportPng(同資料夾不同fpOut、不同寬)時, 各自產出正確寬度且互不覆蓋', async function() {
            let fdBarrier = path.join(fdRun, 'barrier')
            fs.mkdirSync(fdBarrier)
            let restore = setEnv({ FAKE_TEC_MODE: 'png', FAKE_TEC_BARRIER: fdBarrier, FAKE_TEC_BARRIER_N: '3' }) //替身於登記數達3才讀巨集、寫png, 使3個呼叫確定重疊
            mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-01T00:00:00+08:00') }) //凍結時間, 秒級時間戳必相同, 不因跨秒而使修前偶然通過
            try {
                let ws = [200, 300, 400]
                let fps = ws.map((w) => path.join(fdRun, `c${w}.png`))
                await Promise.all(ws.map((w, i) => execExportPng(fpLay, fps[i], { fpExe, widthPic: w }))) //裁定2; 修前: 同秒撞名而共用暫存巨集與暫存png, 後到者找不到png或寬度錯
                ws.forEach((w, i) => {
                    assert.strict.equal(pngWidth(fps[i]), w)
                })
                assert.strict.deepEqual(listTemp(fdRun), [])
                assert.strict.equal(fs.readdirSync(fdBarrier).length, 3) //3個替身皆已登記(確實同時存活)
            }
            finally {
                mock.timers.reset()
                restore()
            }
        })

        it('Tecplot未產出png且本次有寫batch.log時訊息附Err開頭之行', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'logonly' })
            try {
                let fpOut = path.join(fdRun, 'b.png')
                await assert.rejects(
                    execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 }),
                    (err) => {
                        assert.strict.equal(err instanceof Error, true)
                        //spec S3: 前綴維持, 附本次batch.log之Err行(依序, 以' | '串接), 不含非Err行
                        assert.strict.equal(err.message, `can not export fpOut[${fpOut}], batch.log: Err: Cannot find font input file | Err: second error`) //修前: 只有can not export fpOut[...]
                        return true
                    }
                )
                assert.strict.equal(fs.existsSync(fpOut), false)
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4
            }
            finally {
                restore()
            }
        })

        it('batch.log於執行前已存在且本次內容被覆寫時, 只附本次之Err行', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'logonly' })
            try {
                fs.writeFileSync(path.join(fdRun, 'batch.log'), 'Err: old error of previous run\r\n', 'utf8')
                await assert.rejects(
                    execExportPng(fpLay, path.join(fdRun, 'b.png'), { fpExe, widthPic: 200 }),
                    (err) => {
                        assert.strict.equal(err.message.indexOf('Err: Cannot find font input file | Err: second error') >= 0, true) //spec S3
                        assert.strict.equal(err.message.indexOf('old error') < 0, true) //舊內容已被本次覆寫
                        return true
                    }
                )
            }
            finally {
                restore()
            }
        })

        it('batch.log被覆寫但修改時間未變(僅大小改變)時, 仍視為本次所寫而附Err行', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'logsamemtime' })
            try {
                fs.writeFileSync(path.join(fdRun, 'batch.log'), 'Err: old error of previous run, longer than the new content\r\n', 'utf8')
                let fpOut = path.join(fdRun, 'b.png')
                await assert.rejects(
                    execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 }),
                    (err) => {
                        assert.strict.equal(err.message, `can not export fpOut[${fpOut}], batch.log: Err: Cannot find font input file`) //spec S3; 單以修改時間判斷會漏附
                        return true
                    }
                )
            }
            finally {
                restore()
            }
        })

        it('Tecplot未產出png且本次未寫batch.log時, 不附舊batch.log之Err行', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'none' })
            try {
                fs.writeFileSync(path.join(fdRun, 'batch.log'), 'Err: old error of previous run\r\n', 'utf8')
                let fpOut = path.join(fdRun, 'b.png')
                await assert.rejects(
                    execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 }),
                    (err) => {
                        assert.strict.equal(err.message, `can not export fpOut[${fpOut}]`) //spec S3: 本次未寫則不附(前綴與格式不變)
                        return true
                    }
                )
            }
            finally {
                restore()
            }
        })

        it('Tecplot未產出png且無batch.log時, 訊息維持can not export fpOut[...]', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'none' })
            try {
                let fpOut = path.join(fdRun, 'b.png')
                await assert.rejects(
                    execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 }),
                    (err) => {
                        assert.strict.equal(err.message, `can not export fpOut[${fpOut}]`) //spec S3
                        return true
                    }
                )
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4
            }
            finally {
                restore()
            }
        })

        it('Tecplot離開碼非0時原樣reject字串並清暫存巨集', async function() {
            let restore = setEnv({ FAKE_TEC_MODE: 'exit1' })
            try {
                await assert.rejects(
                    execExportPng(fpLay, path.join(fdRun, 'b.png'), { fpExe, widthPic: 200 }),
                    (err) => {
                        //execProcess之reject字串原樣(不包成Error、不截斷): code[離開碼]:\n子行程輸出
                        assert.strict.equal(err, 'code[1]:\nfake tecplot failed\r\n')
                        return true
                    }
                )
                assert.strict.deepEqual(listTemp(fdRun), []) //spec S4; 修前: 暫存巨集殘留
            }
            finally {
                restore()
            }
        })

    })

    //須本機有Tecplot 360 2013R1才實跑, 否則略過; 執行檔位置可由環境變數W_MESH_TECPLOT_EXE指定
    describe('以本機Tecplot實跑', function() {

        let fpExe = process.env.W_MESH_TECPLOT_EXE || 'C:\\Program Files\\Tecplot\\Tec360 2013R1\\bin\\tec360.exe'
        let fdRoot = path.join(fdBase, 'real')
        let cwd0
        let fdRun
        let fpLay

        //fixture: 合成之極小網格(virt、orig各1個brick), 以內建mesh範本填入視角
        let mkFixture = (fd) => {
            let brick = (x0, y0, z0, d, m) => {
                let ps = [
                    [x0, y0, z0], [x0 + d, y0, z0], [x0 + d, y0 + d, z0], [x0, y0 + d, z0],
                    [x0, y0, z0 + d / 10], [x0 + d, y0, z0 + d / 10], [x0 + d, y0 + d, z0 + d / 10], [x0, y0 + d, z0 + d / 10],
                ]
                return ps.map((p) => `${p[0]} ${p[1]} ${p[2]} ${m} 0`).join('\n') + '\n1 2 3 4 5 6 7 8\n'
            }
            let dat = 'TITLE = "Mesh" VARIABLES = "X", "Y", "Z", "M", "TYPE"\n'
            dat += 'ZONE T="virt",N=8, E=1, F=fepoint, ET=brick\n' + brick(0, 0, -10, 100, 3)
            dat += 'ZONE T="orig",N=8, E=1, F=fepoint, ET=brick\n' + brick(20, 20, -10, 20, 5)
            fs.writeFileSync(path.join(fd, 'fx.dat'), dat, 'utf8')
            let kp = {
                XDETAIL_RANGEMIN: -5,
                XDETAIL_RANGEMAX: 105,
                XDETAIL_GRSPACING: 20,
                YDETAIL_RANGEMIN: -5,
                YDETAIL_RANGEMAX: 105,
                YDETAIL_GRSPACING: 20,
                ZDETAIL_RANGEMIN: -12,
                ZDETAIL_RANGEMAX: 2,
                ZDETAIL_GRSPACING: 5,
                ROTATEORIGIN_X: 50,
                ROTATEORIGIN_Y: 50,
                ROTATEORIGIN_Z: -5,
                PSIANGLE: 45,
                THETAANGLE: -30,
                ALPHAANGLE: 0,
                VIEWERPOSITION_X: 550,
                VIEWERPOSITION_Y: -816,
                VIEWERPOSITION_Z: 702,
                VIEWWIDTH: 220,
                fn: 'fx.dat',
            }
            let c = fs.readFileSync(path.resolve('./src/_tecplot_simple_mesh.lay.tmp'), 'utf8')
            for (let k of Object.keys(kp)) {
                c = c.replaceAll(`{${k}}`, String(kp[k]))
            }
            let fp = path.join(fd, 'fx.lay')
            fs.writeFileSync(fp, c, 'utf8')
            return fp
        }

        before(function() {
            if (!fs.existsSync(fpExe)) {
                this.skip()
            }
            cwd0 = process.cwd()
            fs.rmSync(fdRoot, { recursive: true, force: true })
            fs.mkdirSync(path.join(fdRoot, 'fx'), { recursive: true })
            fs.mkdirSync(path.join(fdRoot, 'run'), { recursive: true })
            fpLay = mkFixture(path.join(fdRoot, 'fx'))
            fdRun = path.join(fdRoot, 'run')
            process.chdir(fdRun) //暫存巨集、暫存png與Tecplot之batch.log皆落在cwd
        })

        after(function() {
            if (cwd0) {
                process.chdir(cwd0)
                fs.rmSync(fdRoot, { recursive: true, force: true })
            }
        })

        it('fpOut已存在時覆寫', async function() {
            let fpOut = path.join(fdRun, 'a.png')
            await execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 })
            assert.strict.equal(pngWidth(fpOut), 200)
            await execExportPng(fpLay, fpOut, { fpExe, widthPic: 300 })
            assert.strict.equal(pngWidth(fpOut), 300) //修前: 改名失敗被忽略, 仍為200且未拋錯
        })

        it('fpOut為資料夾時throw', async function() {
            let fpOut = path.join(fdRun, 'isFolder.png')
            fs.mkdirSync(fpOut)
            await assert.rejects(execExportPng(fpLay, fpOut, { fpExe, widthPic: 200 }), isErrMsg('invalid fpOut: must be a file path'))
            assert.strict.deepEqual(listTemp(fdRun), []) //暫存檔已清
        })

        it('Tecplot產圖失敗時訊息附batch.log之錯誤行', async function() {
            let fdNoHome = path.join(fdRoot, 'nohome')
            fs.mkdirSync(fdNoHome, { recursive: true })
            //無字型檔之安裝目錄, Tecplot寫Err: Cannot find font input file
            let restore = setEnv({ TEC_360_2013R1: fdNoHome })
            try {
                await assert.rejects(
                    execExportPng(fpLay, path.join(fdRun, 'b.png'), { fpExe, widthPic: 200 }),
                    /can not export fpOut\[.*\], batch\.log: Err/ //修前: 只有can not export
                )
            }
            finally {
                restore()
            }
        })

    })

})
