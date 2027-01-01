import assert from 'assert'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import cp from 'child_process'
import fsWriteText from 'wsemi/src/fsWriteText.mjs'
import wmt from '../src/WMeshTecplot.mjs'


//測試之臨時資料夾(test/_tmp/write), 每案用獨立子夾, 測完整夾刪除; 不使用./tmp
let fdBase = path.resolve('./test/_tmp/write')
let nFd = 0

//mkd, 建立本案專用之空資料夾
let mkd = () => {
    nFd++
    let fd = path.join(fdBase, `c${nFd}`)
    fs.mkdirSync(fd, { recursive: true })
    return fd
}

//ls, 列出資料夾內之項目名稱(已排序)
let ls = (fd) => {
    return fs.readdirSync(fd).sort()
}

//rd, 讀檔(utf8)
let rd = (fp) => {
    return fs.readFileSync(fp, 'utf8')
}

//isErr, 斷言reject之值為Error且訊息全文相同(訊息規格: 帶參數名與索引, 不回顯輸入值)
let isErr = (msg) => {
    return (err) => {
        assert.ok(err instanceof Error, 'should reject with an Error')
        assert.strictEqual(err.message, msg)
        return true
    }
}


//真實樣本之最小子集: 取自實際網格(_mesh/mesh.json)之前3個元素與其16個節點(節點與元素編號重排為1~16、1~3),
//預期各行(LINES)取自對該網格實際輸出之Tecplot檔(_mesh/cv2tecplot.dat)之對應行(元素行依重排後之編號)
let NODES = [{ 'indn': 1, 'key': '104-82-1', 'x': 321950, 'y': 2730750, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 2, 'key': '104-83-1', 'x': 321950, 'y': 2730850, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 3, 'key': '104-84-1', 'x': 321950, 'y': 2730950, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 4, 'key': '105-82-1', 'x': 322050, 'y': 2730750, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 5, 'key': '105-83-1', 'x': 322050, 'y': 2730850, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 6, 'key': '105-84-1', 'x': 322050, 'y': 2730950, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 7, 'key': '106-82-1', 'x': 322150, 'y': 2730750, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 8, 'key': '106-83-1', 'x': 322150, 'y': 2730850, 'z': -35, 'mat': 2, 'active': 1 }, { 'indn': 9, 'key': '104-82-2', 'x': 321950, 'y': 2730750, 'z': -33.96424, 'mat': 2, 'active': 1 }, { 'indn': 10, 'key': '104-83-2', 'x': 321950, 'y': 2730850, 'z': -33.97165, 'mat': 2, 'active': 1 }, { 'indn': 11, 'key': '104-84-2', 'x': 321950, 'y': 2730950, 'z': -33.97869, 'mat': 2, 'active': 1 }, { 'indn': 12, 'key': '105-82-2', 'x': 322050, 'y': 2730750, 'z': -33.96254, 'mat': 2, 'active': 1 }, { 'indn': 13, 'key': '105-83-2', 'x': 322050, 'y': 2730850, 'z': -33.97009, 'mat': 2, 'active': 1 }, { 'indn': 14, 'key': '105-84-2', 'x': 322050, 'y': 2730950, 'z': -33.97727, 'mat': 2, 'active': 1 }, { 'indn': 15, 'key': '106-82-2', 'x': 322150, 'y': 2730750, 'z': -33.9609, 'mat': 2, 'active': 1 }, { 'indn': 16, 'key': '106-83-2', 'x': 322150, 'y': 2730850, 'z': -33.9686, 'mat': 2, 'active': 1 }]
let ELES = [{ 'inde': 1, 'nodes': [1, 4, 5, 2, 9, 12, 13, 10], 'mat': 2 }, { 'inde': 2, 'nodes': [2, 5, 6, 3, 10, 13, 14, 11], 'mat': 2 }, { 'inde': 3, 'nodes': [4, 7, 8, 5, 12, 15, 16, 13], 'mat': 2 }]
let LINES = [
    '321950 2730750 -35 2 0',
    '321950 2730850 -35 2 0',
    '321950 2730950 -35 2 0',
    '322050 2730750 -35 2 0',
    '322050 2730850 -35 2 0',
    '322050 2730950 -35 2 0',
    '322150 2730750 -35 2 0',
    '322150 2730850 -35 2 0',
    '321950 2730750 -33.96424 2 0',
    '321950 2730850 -33.97165 2 0',
    '321950 2730950 -33.97869 2 0',
    '322050 2730750 -33.96254 2 0',
    '322050 2730850 -33.97009 2 0',
    '322050 2730950 -33.97727 2 0',
    '322150 2730750 -33.9609 2 0',
    '322150 2730850 -33.9686 2 0',
    '1 4 5 2 9 12 13 10',
    '2 5 6 3 10 13 14 11',
    '4 7 8 5 12 15 16 13',
]
let HEAD = 'TITLE = "Mesh" VARIABLES = "X", "Y", "Z", "M", "TYPE"'

//mkMne, 取得樣本之深層複本(各案可自行改動)
let mkMne = (name) => {
    return { name, nodes: JSON.parse(JSON.stringify(NODES)), eles: JSON.parse(JSON.stringify(ELES)) }
}

//expectSample, 樣本寫成單一ZONE之預期全文(依Tecplot ASCII格式逐行組成, 與被測碼無關)
let expectSample = (name) => {
    return `${HEAD}\nZONE T="${name}",N=16, E=3, F=fepoint, ET=brick\n${LINES.join('\n')}\n`
}

//MB, 每累積此字元數(含換行)才寫入串流一次
let MB = 1024 * 1024

//mkBig, 取得n個節點、4個元素之網格(n為10008至900000), 連同換行每一節點行恰為64字元、每一元素行恰為48字元(節點編號皆為5位數), 供須寫入數次之案與字數恰好對齊之案
let mkBig = (name, n) => {
    let nodes = []
    for (let i = 0; i < n; i++) {
        nodes.push({ x: 100000 + i, y: 1234567.5, z: -1234567.5, mat: 1234567890123, type: 100000000000000000000 })
    }
    let eles = [0, 1, 2, 3].map((k) => ({ nodes: [0, 1, 2, 3, 4, 5, 6, 7].map((j) => 10000 + k + j) }))
    return { name, nodes, eles }
}

//expectBig, mkBig寫成單一ZONE之預期全文(逐行組成, 與被測碼無關)
let expectBig = (name, n) => {
    let ls = [HEAD, `ZONE T="${name}",N=${n}, E=4, F=fepoint, ET=brick`]
    for (let i = 0; i < n; i++) {
        ls.push(`${100000 + i} 1234567.5 -1234567.5 1234567890123 100000000000000000000`)
    }
    for (let k = 0; k < 4; k++) {
        ls.push([0, 1, 2, 3, 4, 5, 6, 7].map((j) => String(10000 + k + j)).join(' '))
    }
    return `${ls.join('\n')}\n`
}

//sameText, 比對長文字(只比長度與雜湊, 不展開差異)
let sameText = (c, cExp) => {
    let h = (t) => crypto.createHash('sha256').update(t).digest('hex')
    assert.strictEqual(c.length, cExp.length)
    assert.strictEqual(h(c), h(cExp))
}

//hookStream, 對其間建立之每個寫入串流呼叫fun(s), 回傳還原函數
let hookStream = (fun) => {
    let createWriteStream = fs.createWriteStream
    fs.createWriteStream = function(...args) {
        let s = createWriteStream.apply(this, args)
        fun(s)
        return s
    }
    return () => {
        fs.createWriteStream = createWriteStream
    }
}

//run, 呼叫writeTecplot並記錄其間建立之寫入串流, 回傳{ err, ret, streams }; 供斷言「檢測先於開檔」與「串流必結束」
let run = async(mnes, fp) => {
    let streams = []
    let createWriteStream = fs.createWriteStream
    fs.createWriteStream = function(...args) {
        let s = createWriteStream.apply(this, args)
        streams.push(s)
        return s
    }
    let err = null
    let ret
    try {
        ret = await wmt.writeTecplot(mnes, fp)
    }
    catch (e) {
        err = e
    }
    finally {
        fs.createWriteStream = createWriteStream
    }
    return { err, ret, streams }
}

//wantReject, 於放有舊檔之資料夾執行, 斷言: reject(Error, 訊息全文)、不建立任何寫入串流(檢測先於開檔)、舊檔內容不變、資料夾內無他檔
let wantReject = async(mnes, msg) => {
    let fd = mkd()
    let fp = path.join(fd, 'a.dat')
    fs.writeFileSync(fp, 'OLD CONTENT\n')
    let { err, streams } = await run(mnes, fp)
    assert.ok(err !== null, 'should reject')
    isErr(msg)(err)
    assert.strictEqual(streams.length, 0, 'no file may be opened before validation')
    assert.strictEqual(rd(fp), 'OLD CONTENT\n', 'the existing file must be untouched')
    assert.deepStrictEqual(ls(fd), ['a.dat'])
}


describe('write', function() {

    after(function() {
        //清除本檔之臨時資料夾, 上層test/_tmp為空時一併移除(非空則保留)
        fs.rmSync(fdBase, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.dirname(fdBase))
        }
        catch (err) {}
    })

    describe('valid input: the output is unchanged (real sample subset)', function() {

        it('a single object: exact bytes, resolves undefined', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let ret = await wmt.writeTecplot(mkMne('cv2tecplot'), fp)
            assert.strictEqual(ret, undefined)
            assert.strictEqual(rd(fp), expectSample('cv2tecplot'))
            assert.deepStrictEqual(ls(fd), ['a.dat'])
        })

        it('an array of one object is the same as the object', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            await wmt.writeTecplot([mkMne('cv2tecplot')], fp)
            assert.strictEqual(rd(fp), expectSample('cv2tecplot'))
        })

        it('several objects are written as several ZONEs of the same file, in order', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            await wmt.writeTecplot([mkMne('first'), mkMne('second')], fp)
            let z = (name) => `ZONE T="${name}",N=16, E=3, F=fepoint, ET=brick\n${LINES.join('\n')}\n`
            assert.strictEqual(rd(fp), `${HEAD}\n${z('first')}${z('second')}`)
            assert.deepStrictEqual(ls(fd), ['a.dat'])
        })

        it('mat and type missing are written as 0; other keys of nodes and eles are ignored', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let mne = {
                name: 'm',
                nodes: [
                    { x: 1, y: 2, z: 3 },
                    { x: 4, y: 5, z: 6, mat: 7 },
                    { x: 7, y: 8, z: 9, mat: 3, type: 8, key: 'k', active: 1, other: { a: 1 } },
                    { x: 1, y: 1, z: 1, mat: undefined, type: undefined },
                ],
                eles: [{ nodes: [1, 2, 3, 4, 1, 2, 3, 4], mat: 9, other: 'z' }],
            }
            await wmt.writeTecplot(mne, fp)
            assert.strictEqual(rd(fp), `${HEAD}\nZONE T="m",N=4, E=1, F=fepoint, ET=brick\n1 2 3 0 0\n4 5 6 7 0\n7 8 9 3 8\n1 1 1 0 0\n1 2 3 4 1 2 3 4\n`)
        })

        it('numbers are written the way JavaScript prints them (negative, decimal, exponent, -0)', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let mne = {
                name: 'm',
                nodes: [
                    { x: -1.5, y: 1e21, z: 1.5e-7, mat: -0, type: 0.1 + 0.2 },
                    { x: 123456789.123456, y: -0.000001, z: 2 ** 53, mat: 1e-7, type: -3 },
                ],
                eles: [{ nodes: [1, 2, 1, 2, 1, 2, 1, 2] }],
            }
            await wmt.writeTecplot(mne, fp)
            assert.strictEqual(rd(fp), `${HEAD}\nZONE T="m",N=2, E=1, F=fepoint, ET=brick\n-1.5 1e+21 1.5e-7 0 0.30000000000000004\n123456789.123456 -0.000001 9007199254740992 1e-7 -3\n1 2 1 2 1 2 1 2\n`)
        })

        it('numeric strings made of plain digits are written as the same digits', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let mne = {
                name: 'm',
                nodes: [
                    { x: '10', y: '-2.5', z: '30', mat: '1', type: '2' },
                    { x: 1, y: 2, z: 3 },
                ],
                eles: [{ nodes: ['1', '2', 1, 2, 1, 2, 1, 2] }],
            }
            await wmt.writeTecplot(mne, fp)
            assert.strictEqual(rd(fp), `${HEAD}\nZONE T="m",N=2, E=1, F=fepoint, ET=brick\n10 -2.5 30 1 2\n1 2 3 0 0\n1 2 1 2 1 2 1 2\n`)
        })

        it('a name with spaces, commas, apostrophes, single quotes and non-ASCII is written as given', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let name = `zone a, b's 中文 (1)/x`
            await wmt.writeTecplot(mkMne(name), fp)
            assert.strictEqual(rd(fp), expectSample(name))
        })

        it('an existing target is replaced', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            fs.writeFileSync(fp, 'OLD CONTENT '.repeat(1000))
            await wmt.writeTecplot(mkMne('n'), fp)
            assert.strictEqual(rd(fp), expectSample('n'))
            assert.deepStrictEqual(ls(fd), ['a.dat'])
        })

        it('a path with a ".." segment is resolved first: written where it points, no folder created', async function() {
            let fd = mkd()
            let fp = `${fd}${path.sep}missing${path.sep}..${path.sep}a.dat` //path.join會先正規化, 故以字串組合保留..
            await wmt.writeTecplot(mkMne('n'), fp)
            assert.deepStrictEqual(ls(fd), ['a.dat'])
            assert.strictEqual(rd(path.join(fd, 'a.dat')), expectSample('n'))
        })

        it('the folder of the target does not exist: rejects, creates nothing', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'missing', 'a.dat')
            //I/O失敗: reject為帶code之Error, 訊息不帶輸入值
            await assert.rejects(wmt.writeTecplot(mkMne('n'), fp), (err) => {
                assert.deepStrictEqual([err instanceof Error, err.code, err.message], [true, 'ENOENT', 'operation failed (code ENOENT)'])
                return true
            })
            assert.deepStrictEqual(ls(fd), [])
        })

    })

    describe('invalid mnes, name, nodes, eles: rejected with the parameter name and the index, before any file is opened', function() {

        it('mnes is not a non-empty object or array', async function() {
            for (let v of [null, undefined, 5, 'abc', true, [], {}]) {
                await wantReject(v, 'invalid mnes: must be a non-empty object or array')
            }
        })

        it('name missing, empty or not a string', async function() {
            for (let v of [undefined, null, '', 5, true, {}, ['a']]) {
                let mne = mkMne('n')
                mne.name = v
                await wantReject(mne, 'invalid mnes[0].name: must be a non-empty string')
            }
            let mne = mkMne('n')
            delete mne.name
            await wantReject(mne, 'invalid mnes[0].name: must be a non-empty string')
            await wantReject([mkMne('n'), mne], 'invalid mnes[1].name: must be a non-empty string') //第2筆無效時, 第1筆不得已寫出
        })

        it('nodes is not a non-empty array', async function() {
            for (let v of [undefined, null, [], 'abc', 5, {}, { length: 1, 0: { x: 0, y: 0, z: 0 } }]) {
                let mne = mkMne('n')
                mne.nodes = v
                await wantReject(mne, 'invalid mnes[0].nodes: must be a non-empty array')
            }
            let mne = mkMne('n')
            delete mne.nodes
            await wantReject([mkMne('n'), mne], 'invalid mnes[1].nodes: must be a non-empty array')
        })

        it('eles is not a non-empty array', async function() {
            for (let v of [undefined, null, [], 'abc', 5, {}, { length: 1, 0: { nodes: [1, 2, 3, 4, 5, 6, 7, 8] } }]) {
                let mne = mkMne('n')
                mne.eles = v
                await wantReject(mne, 'invalid mnes[0].eles: must be a non-empty array')
            }
            let mne = mkMne('n')
            delete mne.eles
            await wantReject([mkMne('n'), mne], 'invalid mnes[1].eles: must be a non-empty array')
        })

        //只有一個元素而該元素無效(null、{}、[]、''、undefined、空位)時, 訊息與多個元素時相同(指出是哪一個), 不誤報為「不是陣列」
        it('an array whose only element is invalid gets the message with the index, the same as an array of several elements', async function() {
            let empties = [[null], [undefined], [{}], [[]], [''], new Array(1)]
            for (let v of empties) {
                await wantReject(v, 'invalid mnes[0].name: must be a non-empty string')

                let mne = mkMne('n')
                mne.nodes = v
                await wantReject(mne, 'invalid mnes[0].nodes[0].x: must be a valid number')
                mne.nodes = [...v, ...mkMne('n').nodes]
                await wantReject(mne, 'invalid mnes[0].nodes[0].x: must be a valid number')

                mne = mkMne('n')
                mne.eles = v
                await wantReject(mne, 'invalid mnes[0].eles[0].nodes: must be an array of 8 node numbers')
                mne.eles = [...v, ...mkMne('n').eles]
                await wantReject(mne, 'invalid mnes[0].eles[0].nodes: must be an array of 8 node numbers')
            }
        })

    })

    //無效之數字(x、y、z須為有效數字, 缺漏不得以0取代; mat、type缺漏為0, 有給則須為有效數字)
    let BAD_NUMS = [
        ['null', null],
        ['NaN', NaN],
        ['Infinity', Infinity],
        ['-Infinity', -Infinity],
        ['abc', 'abc'],
        ['empty string', ''],
        ['blank string', '  '],
        ['dash', '-'],
        ['NP', 'NP'],
        ['hex string', '0x10'],
        ['overflow string', '1e400'],
        ['underflow string', '1e-400'],
        ['Infinity string', 'Infinity'],
        ['true string', 'true'],
        ['thousands separator', '1,234'],
        ['true', true],
        ['false', false],
        ['object', {}],
        ['array', [1]],
        ['BigInt', 10n],
        ['Number object', new Number(1)], // eslint-disable-line no-new-wrappers
    ]

    describe('invalid node values: rejected with the index, before any file is opened', function() {

        for (let ax of ['x', 'y', 'z']) {
            it(`${ax}: ${BAD_NUMS.length} invalid values, a missing key, and a node that is not an object`, async function() {
                for (let [title, v] of BAD_NUMS) {
                    let mne = mkMne('n')
                    mne.nodes[2][ax] = v
                    try {
                        await wantReject(mne, `invalid mnes[0].nodes[2].${ax}: must be a valid number`)
                    }
                    catch (err) {
                        err.message = `[${title}] ${err.message}`
                        throw err
                    }
                }

                //缺漏(不得補0)與明確給undefined
                let mne = mkMne('n')
                delete mne.nodes[2][ax]
                await wantReject(mne, `invalid mnes[0].nodes[2].${ax}: must be a valid number`)
                mne = mkMne('n')
                mne.nodes[2][ax] = undefined
                await wantReject(mne, `invalid mnes[0].nodes[2].${ax}: must be a valid number`)
            })
        }

        it('a node that is not an object (null, number, string, array)', async function() {
            for (let v of [null, undefined, 5, 'abc', [1, 2, 3]]) {
                let mne = mkMne('n')
                mne.nodes[5] = v
                await wantReject(mne, 'invalid mnes[0].nodes[5].x: must be a valid number')
            }
        })

        for (let k of ['mat', 'type']) {
            it(`${k}: ${BAD_NUMS.length} invalid values (a missing ${k} is written as 0)`, async function() {
                for (let [title, v] of BAD_NUMS) {
                    let mne = mkMne('n')
                    mne.nodes[3][k] = v
                    try {
                        await wantReject(mne, `invalid mnes[0].nodes[3].${k}: must be a valid number`)
                    }
                    catch (err) {
                        err.message = `[${title}] ${err.message}`
                        throw err
                    }
                }
            })
        }

        it('the index of the zone is given (several objects), and nothing of the earlier zones is written', async function() {
            let bad = mkMne('b')
            bad.nodes[7].y = null
            await wantReject([mkMne('a'), bad], 'invalid mnes[1].nodes[7].y: must be a valid number')
            await wantReject([mkMne('a'), mkMne('b'), bad], 'invalid mnes[2].nodes[7].y: must be a valid number')
        })

        it('numeric strings are converted: the written value is the number the string stands for', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let mne = {
                name: 'm',
                nodes: [
                    { x: ' 12 ', y: '1e3', z: '010', mat: ' 2 ', type: '-0.50' },
                    { x: '+7', y: '.5', z: '5.', mat: '1E2', type: '3e-2' },
                ],
                eles: [{ nodes: [' 1 ', '2', '1e0', '2.0', '1', '2', '1', '2'] }],
            }
            await wmt.writeTecplot(mne, fp)
            assert.strictEqual(rd(fp), `${HEAD}\nZONE T="m",N=2, E=1, F=fepoint, ET=brick\n12 1000 10 2 -0.5\n7 0.5 5 100 0.03\n1 2 1 2 1 2 1 2\n`)
        })

        it('the number is a double-precision number: a string with more digits is written as the nearest one', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let mne = {
                name: 'm',
                nodes: [{ x: '9007199254740993', y: '1.0000000000000001', z: '0.1234567890123456789', mat: '4.00000000000000000001', type: 0 }],
                eles: [{ nodes: [1, 1, 1, 1, 1, 1, 1, 1] }],
            }
            await wmt.writeTecplot(mne, fp)
            assert.strictEqual(rd(fp), `${HEAD}\nZONE T="m",N=1, E=1, F=fepoint, ET=brick\n9007199254740992 1 0.12345678901234568 4 0\n1 1 1 1 1 1 1 1\n`)
        })

    })

    describe('invalid element nodes: rejected with the index, before any file is opened', function() {

        let MSG_ARR = (i, j) => `invalid mnes[${i}].eles[${j}].nodes: must be an array of 8 node numbers`
        let MSG_NO = (i, j, k) => `invalid mnes[${i}].eles[${j}].nodes[${k}]: must be a node number (an integer from 1 to the number of nodes)`

        it('nodes missing, not an array, or not 8 entries (missing used to be written as an empty line)', async function() {
            //Int32Array: 修前以join寫出(偶然可用), 現只收一般陣列(README〈Breaking changes〉已載)
            for (let v of [undefined, null, 'abc', 5, {}, [], [1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5, 6, 7, 8, 9], new Int32Array([1, 2, 3, 4, 5, 6, 7, 8])]) {
                let mne = mkMne('n')
                mne.eles[1].nodes = v
                await wantReject(mne, MSG_ARR(0, 1))
            }
            let mne = mkMne('n')
            delete mne.eles[1].nodes
            await wantReject(mne, MSG_ARR(0, 1))
        })

        it('an element that is not an object (null, number, string)', async function() {
            for (let v of [null, undefined, 5, 'abc']) {
                let mne = mkMne('n')
                mne.eles[2] = v
                await wantReject(mne, MSG_ARR(0, 2))
            }
        })

        it('every one of the 8 positions is checked (first and last included)', async function() {
            for (let k = 0; k < 8; k++) {
                for (let v of [null, 0, 17, -1, 1.5, '1.5', 'a', NaN, Infinity, true, 1n, '']) {
                    let mne = mkMne('n')
                    mne.eles[1].nodes[k] = v
                    await wantReject(mne, MSG_NO(0, 1, k))
                }
            }
        })

        it('the node numbers are 1 to the number of nodes (both ends accepted)', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let mne = mkMne('n')
            mne.eles[0].nodes = [1, 16, 1, 16, 1, 16, 1, 16]
            await wmt.writeTecplot(mne, fp)
            assert.strictEqual(rd(fp), expectSample('n').replace('1 4 5 2 9 12 13 10', '1 16 1 16 1 16 1 16'))
        })

        it('the number of nodes is that of the same zone (several objects)', async function() {
            let small = {
                name: 's',
                nodes: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }],
                eles: [{ nodes: [1, 2, 1, 2, 1, 2, 1, 3] }], //3超過本zone之節點數2(即使他zone有16個)
            }
            await wantReject([mkMne('a'), small], MSG_NO(1, 0, 7))
        })

    })

    describe('name: a double quote, a backslash or a control character would break the ZONE line', function() {

        let MSG = (i) => `invalid mnes[${i}].name: must be a single-line string without double quotes, backslashes or control characters`

        //Tecplot之ZONE列以雙引號括住標題; 雙引號會提早結束標題而使其後之文字被當成ZONE參數, 換行會拆行; 反斜線為Tecplot文字之跳脫字元, 結尾之反斜線會跳脫收尾之雙引號
        it('rejected (no escaping is attempted: the escape rules of Tecplot cannot be verified here)', async function() {
            let BAD = [
                'a"b',
                '"',
                'abc"',
                'a\\b',
                'abc\\',
                'a\nb',
                'a\rb',
                'a\r\nb',
                'a\tb',
                'a\x00b',
                'a\x1fb',
                'a\x7fb',
                'x",N=1, E=1, F=fepoint, ET=brick\nZONE T="y', //標題注入ZONE參數與另一個ZONE列
            ]
            for (let v of BAD) {
                await wantReject(mkMne(v), MSG(0))
            }
            await wantReject([mkMne('ok'), mkMne('a"b')], MSG(1))
            await wantReject([mkMne('ok'), mkMne('ok2'), mkMne('a\nb')], MSG(2))
        })

    })

    describe('fpOut: invalid targets are rejected before any file is opened', function() {

        it('not a non-empty string, a NUL character, blank', async function() {
            let cases = [
                [undefined, 'invalid fpOut: must be a non-empty string'],
                [null, 'invalid fpOut: must be a non-empty string'],
                [5, 'invalid fpOut: must be a non-empty string'],
                ['', 'invalid fpOut: must be a non-empty string'],
                [{}, 'invalid fpOut: must be a non-empty string'],
                ['a\0b.dat', 'invalid fpOut: must not contain a NUL character'],
                ['   ', 'invalid fpOut: must be a non-blank string'],
            ]
            for (let [v, msg] of cases) {
                let { err, streams } = await run(mkMne('n'), v)
                assert.ok(err !== null, 'should reject')
                isErr(msg)(err)
                assert.strictEqual(streams.length, 0)
            }
        })

        it('check order: mnes shape, then fpOut, then each mne (both invalid: the fpOut message wins)', async function() {
            let bad = mkMne('n')
            bad.nodes[0].x = null
            let { err, streams } = await run(bad, '')
            isErr('invalid fpOut: must be a non-empty string')(err)
            assert.strictEqual(streams.length, 0)

            //mnes形狀最先: mnes無效時不論fpOut為何, 回mnes之訊息
            let r = await run(null, '')
            isErr('invalid mnes: must be a non-empty object or array')(r.err)
        })

        it('an existing folder, or a path ending with a separator', async function() {
            let fd = mkd()
            let fdSub = path.join(fd, 'sub')
            fs.mkdirSync(fdSub)
            for (let v of [fdSub, `${fdSub}${path.sep}`, `${fdSub}/`, path.join(fd, 'new') + path.sep, path.join(fd, 'new') + '/']) {
                let { err, streams } = await run(mkMne('n'), v)
                assert.ok(err !== null, 'should reject')
                isErr('invalid fpOut: must be a file path')(err)
                assert.strictEqual(streams.length, 0)
            }
            assert.deepStrictEqual(ls(fd), ['sub'])
            assert.deepStrictEqual(ls(path.join(fd, 'sub')), [])
        })

        it('on Windows, a name in the path that ends with a dot or a space, or is a reserved name without an extension: an existing target of such a name is untouched', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let fd = mkd()
            let fpOld = `${fd}${path.sep}a.`
            fs.writeFileSync(fpOld, 'OLD CONTENT\n') //Node can write such a name: a file left by an earlier version
            try {
                let bad = mkMne('n')
                bad.nodes[0].x = null
                for (let name of ['a.', 'a ', 'nul', 'COM1', 'sub./a.dat', 'nul/a.dat']) {
                    for (let mne of [mkMne('n'), bad]) { //checked with fpOut, before each mne
                        let { err, streams } = await run(mne, `${fd}${path.sep}${name}`)
                        assert.ok(err !== null, `should reject: ${name}`)
                        isErr('invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space')(err)
                        assert.strictEqual(streams.length, 0, name)
                    }
                }
                assert.deepStrictEqual(ls(fd), ['a.'])
                assert.strictEqual(fs.readFileSync(fpOld, 'utf8'), 'OLD CONTENT\n')
            }
            finally {
                if (fs.existsSync(fpOld)) {
                    fs.unlinkSync(fpOld) //rmSync may not remove a name that ends with a dot
                }
            }
        })

        //規則帳本R-WT-05: 名稱含控制字元或<>:"|?*者, 與其他fpOut檢測同在開檔之前拒絕, 檔名與上層資料夾名各有其訊息
        it('on Windows, a name in the path with a control character or one of <>:"|?*: rejected before any file is opened, no temporary file', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let msgName = 'invalid fpOut: must not contain a name with control characters or <>:"|?*'
            let msgParent = 'invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*'
            let fd = mkd()
            fs.writeFileSync(path.join(fd, 'a'), 'OLD CONTENT\n') //'a:b.dat'於Windows指向此檔之替代資料流
            let bad = mkMne('n')
            bad.nodes[0].x = null
            for (let c of ['<', '>', ':', '"', '|', '?', '*', '\t', '\n']) {
                for (let [name, msg] of [[`a${c}b.dat`, msgName], [`s${c}b/a.dat`, msgParent]]) {
                    for (let mne of [mkMne('n'), bad]) { //與fpOut之其他檢測相同, 先於各mne
                        let { err, streams } = await run(mne, `${fd}${path.sep}${name}`)
                        assert.ok(err !== null, `should reject: ${name}`)
                        isErr(msg)(err)
                        assert.strictEqual(streams.length, 0, name)
                    }
                }
            }
            assert.deepStrictEqual(ls(fd), ['a'])
            assert.strictEqual(rd(path.join(fd, 'a')), 'OLD CONTENT\n')
        })

        //規則帳本R-WT-10: 相對路徑依呼叫當時之工作目錄解讀, 呼叫後改變工作目錄不影響寫出之位置
        it('a relative fpOut refers to the working directory at the time of the call, an absolute one is used as it is', function() {
            this.timeout(60000)
            let fpTool = path.resolve('./test/tools/runAfterChdir.mjs')
            for (let isAbs of [false, true]) {
                let fd = mkd()
                let fdA = path.join(fd, 'a')
                let fdB = path.join(fd, 'b')
                for (let v of [fdA, fdB]) {
                    fs.mkdirSync(path.join(v, 'sub'), { recursive: true })
                    fs.writeFileSync(path.join(v, 'sub', 'o.dat'), `OLD ${path.basename(v)}\n`)
                }
                let fpOut = isAbs ? path.join(fdA, 'sub', 'o.dat') : './sub/o.dat'
                let r = cp.spawnSync(process.execPath, [fpTool, fdA, fdB, 'writeTecplot', JSON.stringify([mkMne('n'), fpOut])], { windowsHide: true, encoding: 'utf8', timeout: 30000 })
                assert.strictEqual(r.status, 0, r.stderr)
                assert.deepStrictEqual(JSON.parse(r.stdout), { ok: true })
                assert.strictEqual(rd(path.join(fdA, 'sub', 'o.dat')), expectSample('n'))
                assert.strictEqual(rd(path.join(fdB, 'sub', 'o.dat')), 'OLD b\n')
                assert.deepStrictEqual([ls(fdA), ls(path.join(fdA, 'sub')), ls(fdB), ls(path.join(fdB, 'sub'))], [['sub'], ['o.dat'], ['sub'], ['o.dat']])
            }
        })

        it('a name is rejected only when the file functions of wsemi reject it (nul.txt and so on are written)', async function() {
            let fd = mkd()
            let fdRef = mkd()
            let nRejected = 0
            for (let name of ['nul.txt', 'con.dat', 'aux.a.b', '.dat', 'a .dat', 'com10', 'nul2', 'a.', 'lpt1 ', 'prn', 'CONIN$']) {
                let ref = fsWriteText(`${fdRef}${path.sep}${name}`, 'x').error
                let { err } = await run(mkMne('n'), `${fd}${path.sep}${name}`)
                if (ref === undefined) {
                    assert.strictEqual(err, null, name)
                    assert.strictEqual(rd(`${fd}${path.sep}${name}`), expectSample('n'), name)
                }
                else {
                    nRejected++
                    isErr(ref.replace('invalid fp: ', 'invalid fpOut: '))(err)
                }
            }
            assert.strictEqual(nRejected, process.platform === 'win32' ? 4 : 0)
        })

    })

    describe('writing is all-or-nothing (no truncated target, no half file, no open stream, no temporary file)', function() {

        it('the second zone is invalid: the existing target is not truncated and nothing is created', async function() {
            let bad = mkMne('b')
            bad.nodes[0].x = 'abc'
            await wantReject([mkMne('a'), bad], 'invalid mnes[1].nodes[0].x: must be a valid number')
        })

        it('a failed call leaves no stream open (every stream created is closed or destroyed)', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let bad = mkMne('b')
            bad.nodes[1].z = null
            let { err, streams } = await run([mkMne('a'), bad], fp)
            assert.ok(err !== null)
            assert.strictEqual(streams.length, 0, 'validation failure must not open any stream')
            for (let s of streams) {
                assert.ok(s.closed || s.destroyed, 'a stream is left open')
            }
        })

        it('a synchronous throw while writing still ends the stream, removes the temporary file and keeps the old target', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            fs.writeFileSync(fp, 'OLD CONTENT\n')

            //令串流之write於第4次呼叫時同步拋錯(檢測已通過後之寫入階段例外), 其前3次之內容已寫入暫存檔
            let createWriteStream = fs.createWriteStream
            let streams = []
            let thrown = 0
            fs.createWriteStream = function(fpw, opt) {
                let s = createWriteStream.call(this, fpw, opt)
                streams.push(s)
                let write = s.write.bind(s)
                let n = 0
                s.write = (...args) => {
                    n++
                    if (n === 4) {
                        thrown++
                        throw new Error('injected sync failure')
                    }
                    return write(...args)
                }
                return s
            }
            try {
                await assert.rejects(wmt.writeTecplot(mkBig('n', 60000), fp), (err) => err instanceof Error && err.message === 'injected sync failure')
            }
            finally {
                fs.createWriteStream = createWriteStream
            }
            assert.strictEqual(thrown, 1)
            assert.strictEqual(rd(fp), 'OLD CONTENT\n')
            assert.deepStrictEqual(ls(fd), ['a.dat'])
            assert.strictEqual(streams.length, 1)
            for (let s of streams) {
                assert.ok(s.closed, 'a stream is left open')
            }
        })

        //寫入階段拋出(或串流拒絕)之值可為任何值(輸入之存取器由呼叫端提供), 不得以「錯誤值是否為null」判斷有無失敗: 為null、undefined等值時亦須拒絕、保留舊檔、刪除暫存檔
        it('whatever value is thrown while writing (null, undefined, 0, "", false, NaN, an Error), the call rejects with it and keeps the old target', async function() {
            let ERR = new Error('thrown by the input')
            for (let v of [null, undefined, 0, '', false, NaN, 'abc', ERR]) {
                let fd = mkd()
                let fp = path.join(fd, 'a.dat')
                fs.writeFileSync(fp, 'OLD CONTENT\n')
                let mne = mkMne('n')
                let x = mne.nodes[2].x
                let reads = 0
                Object.defineProperty(mne.nodes[2], 'x', {
                    get() {
                        reads++
                        if (reads === 1) {
                            return x //檢測時為有效值
                        }
                        throw v //寫出時拋出
                    },
                })
                let r = await wmt.writeTecplot(mne, fp).then(() => ({ ok: true }), (e) => ({ ok: false, e }))
                assert.strictEqual(reads, 2, 'the value is thrown in the writing stage')
                assert.strictEqual(r.ok, false, `should reject: ${String(v)}`)
                assert.ok(Object.is(r.e, v), `should reject with the thrown value: ${String(v)}`)
                assert.strictEqual(rd(fp), 'OLD CONTENT\n', String(v))
                assert.deepStrictEqual(ls(fd), ['a.dat'], String(v))
            }
        })

        it('a stream that fails with undefined or null is a failure too', async function() {
            for (let v of [undefined, null, new Error('stream failure')]) {
                let fd = mkd()
                let fp = path.join(fd, 'a.dat')
                fs.writeFileSync(fp, 'OLD CONTENT\n')
                let createWriteStream = fs.createWriteStream
                let emitted = 0
                fs.createWriteStream = function(fpw, opt) {
                    let s = createWriteStream.call(this, fpw, opt)
                    s.once('open', () => {
                        emitted++
                        s.emit('error', v)
                    })
                    return s
                }
                let r
                try {
                    r = await wmt.writeTecplot(mkMne('n'), fp).then(() => ({ ok: true }), () => ({ ok: false }))
                }
                finally {
                    fs.createWriteStream = createWriteStream
                }
                assert.strictEqual(emitted, 1)
                assert.strictEqual(r.ok, false, String(v))
                assert.strictEqual(rd(fp), 'OLD CONTENT\n', String(v))
                assert.deepStrictEqual(ls(fd), ['a.dat'], String(v))
            }
        })

        it('an error thrown while writing wins over a later stream error', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            fs.writeFileSync(fp, 'OLD CONTENT\n')
            let createWriteStream = fs.createWriteStream
            let emitted = 0
            fs.createWriteStream = function(fpw, opt) {
                let s = createWriteStream.call(this, fpw, opt)
                s.once('open', () => {
                    emitted++
                    s.emit('error', new Error('later stream failure'))
                })
                return s
            }
            let mne = mkMne('n')
            let reads = 0
            Object.defineProperty(mne.nodes[2], 'x', {
                get() {
                    reads++
                    if (reads === 1) {
                        return 1
                    }
                    throw null // eslint-disable-line no-throw-literal
                },
            })
            let r
            try {
                r = await wmt.writeTecplot(mne, fp).then(() => ({ ok: true }), (e) => ({ ok: false, e }))
            }
            finally {
                fs.createWriteStream = createWriteStream
            }
            assert.strictEqual(emitted, 1)
            assert.strictEqual(r.ok, false)
            assert.strictEqual(r.e, null) //先發生者為準
            assert.strictEqual(rd(fp), 'OLD CONTENT\n')
            assert.deepStrictEqual(ls(fd), ['a.dat'])
        })

        it('a target name with a character that is not accepted in the temporary name is written, the temporary name has no prefix then', async function() {
            let createWriteStream = fs.createWriteStream
            for (let [name, pre] of [['a\x7fb.dat', false], ['ab.dat', true]]) { //'ab.dat'為對照
                let fd = mkd()
                let fp = path.join(fd, name)
                let tmps = []
                fs.createWriteStream = function(fpw, opt) {
                    tmps.push(String(fpw))
                    return createWriteStream.call(this, fpw, opt)
                }
                try {
                    await wmt.writeTecplot(mkMne('n'), fp)
                }
                finally {
                    fs.createWriteStream = createWriteStream
                }
                assert.strictEqual(rd(fp), expectSample('n'))
                assert.deepStrictEqual(ls(fd), [name])
                assert.strictEqual(tmps.length, 1)
                assert.strictEqual(path.dirname(tmps[0]), path.resolve(fd))
                assert.strictEqual(path.basename(tmps[0]).startsWith('a'), pre, path.basename(tmps[0]))
                assert.ok(tmps[0].endsWith('.tmp'))
            }
        })

        it('name, nodes and eles of each mne are read once, the checked values are the ones written', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let base = mkMne('n')
            let reads = { name: 0, nodes: 0, eles: 0 }
            let mne = {}
            for (let k of ['name', 'nodes', 'eles']) {
                Object.defineProperty(mne, k, {
                    enumerable: true,
                    get() {
                        reads[k]++
                        return base[k]
                    },
                })
            }
            await wmt.writeTecplot(mne, fp)
            assert.deepStrictEqual(reads, { name: 1, nodes: 1, eles: 1 })
            assert.strictEqual(rd(fp), expectSample('n'))
        })

        it('success leaves only the target (no temporary file), all streams closed', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let { err, streams } = await run(mkMne('n'), fp)
            assert.strictEqual(err, null)
            assert.deepStrictEqual(ls(fd), ['a.dat'])
            for (let s of streams) {
                assert.ok(s.closed, 'a stream is left open')
            }
        })

        it('a target name near the limit of one path segment (255) can be written: the temporary name is cut, not longer than the limit', async function() {
            let createWriteStream = fs.createWriteStream
            let names = ['a'.repeat(219 - 4) + '.dat', 'b'.repeat(255 - 4) + '.dat', '測'.repeat(83) + '.dat'] //末者共253個UTF-8位元組(多數檔案系統之上限以位元組計)
            for (let name of [...names, 'c.dat']) { //'c'為對照: 短檔名
                let fd = mkd()
                let fp = path.join(fd, name)
                let tmps = []
                fs.createWriteStream = function(fpw, opt) {
                    tmps.push(String(fpw))
                    return createWriteStream.call(this, fpw, opt)
                }
                try {
                    await wmt.writeTecplot(mkMne('n'), fp)
                }
                finally {
                    fs.createWriteStream = createWriteStream
                }
                assert.strictEqual(rd(fp), expectSample('n'))
                assert.deepStrictEqual(ls(fd), [name])
                assert.strictEqual(tmps.length, 1)
                let nameTmp = path.basename(tmps[0])
                assert.strictEqual(path.dirname(tmps[0]), path.resolve(fd)) //同資料夾
                assert.ok(Buffer.byteLength(nameTmp) <= 255, `${Buffer.byteLength(nameTmp)} bytes`)
                assert.ok(nameTmp.startsWith(name.slice(0, 40)) && nameTmp.endsWith('.tmp'), nameTmp) //可辨識出自哪一輸出檔
            }
        })

        it('a target that cannot be replaced: rejects, keeps the old content, leaves no temporary file', async function() {
            if (process.platform !== 'win32') {
                this.skip() //以不共用開檔(UV_FS_O_EXLOCK)使rename失敗, 僅Windows
            }
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            fs.writeFileSync(fp, 'OLD CONTENT\n')
            let h = fs.openSync(fp, fs.constants.O_RDONLY | 0x10000000)
            try {
                //前提: 獨占開檔確實使改名失敗(依libuv實作, 否則略過, 不使本案因環境差異而誤紅)
                //探測只改名一次: 失敗(被擋)才續行; 成功(未被擋)則改回原名後略過, 不留下被改名之檔
                let fp2 = `${fp}.probe`
                let blocked = false
                try {
                    fs.renameSync(fp, fp2)
                }
                catch (err) {
                    blocked = true
                }
                if (!blocked) {
                    fs.renameSync(fp2, fp)
                    this.skip()
                }
                await assert.rejects(wmt.writeTecplot(mkMne('n'), fp))
            }
            finally {
                fs.closeSync(h)
            }
            assert.strictEqual(rd(fp), 'OLD CONTENT\n')
            assert.deepStrictEqual(ls(fd), ['a.dat'])
        })

        it('the target is replaced only after the temporary file has been closed', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let ev = []
            let createWriteStream = fs.createWriteStream
            let renameSync = fs.renameSync
            fs.createWriteStream = function(fpw, opt) {
                let s = createWriteStream.call(this, fpw, opt)
                if (String(fpw).endsWith('.tmp')) {
                    s.on('close', () => {
                        ev.push('close')
                    })
                }
                return s
            }
            fs.renameSync = function(fpOld, fpNew) {
                ev.push('rename')
                return renameSync.call(this, fpOld, fpNew)
            }
            try {
                await wmt.writeTecplot(mkMne('n'), fp)
            }
            finally {
                fs.createWriteStream = createWriteStream
                fs.renameSync = renameSync
            }
            assert.deepStrictEqual(ev, ['close', 'rename'])
            assert.strictEqual(rd(fp), expectSample('n'))
        })

        it('a target that is a link to a folder (junction) cannot be replaced: rejects, leaves the link and its target untouched, no temporary file', async function() {
            let fd = mkd()
            let fdSub = path.join(fd, 'sub')
            fs.mkdirSync(fdSub)
            fs.writeFileSync(path.join(fdSub, 'keep.txt'), 'KEEP')
            let fp = path.join(fd, 'link.dat')
            try {
                fs.symlinkSync(fdSub, fp, 'junction') //目錄連結(junction), Windows無須系統管理員權限
            }
            catch (err) {
                this.skip() //無法建立連結之環境
            }
            try {
                let { err, streams } = await run(mkMne('n'), fp)
                assert.deepStrictEqual([err instanceof Error, err.code, err.message], [true, 'EINVAL', 'invalid fpNew: must be a file or not exist'])
                assert.strictEqual(streams.length, 0, 'no temporary file may be opened for a target that is a link')
                assert.ok(fs.lstatSync(fp).isSymbolicLink(), 'the link should remain')
                assert.deepStrictEqual(ls(fd), ['link.dat', 'sub'])
                assert.deepStrictEqual(ls(fdSub), ['keep.txt'])

                //檢測次序: 網格無效者先於目標為連結者
                let bad = mkMne('n')
                bad.nodes[0].x = 'abc'
                let r = await run(bad, fp)
                isErr('invalid mnes[0].nodes[0].x: must be a valid number')(r.err)
            }
            finally {
                fs.rmSync(fp) //先拆除連結再由after遞迴刪除夾具(遞迴刪除前須拆目錄連結)
            }
        })

        it('a target that becomes a folder while the input is being checked: rejects before any temporary file is opened', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let base = mkMne('n')
            let mne = {
                nodes: base.nodes,
                eles: base.eles,
                get name() { //檢測fpOut之後才讀取網格, 於此時建立同名資料夾
                    fs.mkdirSync(fp)
                    return 'n'
                },
            }
            let { err, streams } = await run(mne, fp)
            assert.deepStrictEqual([err instanceof Error, err.code, err.message], [true, 'EISDIR', 'invalid fpNew: must be a file or not exist'])
            assert.strictEqual(streams.length, 0)
            assert.deepStrictEqual(ls(fd), ['a.dat'])
            assert.deepStrictEqual(ls(fp), [])
        })

        it('a target whose kind changes to a link while the file is being written: rejects, leaves the link and its target untouched, no temporary file', async function() {
            let fd = mkd()
            let fdSub = path.join(fd, 'sub')
            fs.mkdirSync(fdSub)
            let fp = path.join(fd, 'a.dat')
            let restore = hookStream((s) => {
                s.once('open', () => {
                    fs.symlinkSync(fdSub, fp, 'junction')
                })
            })
            let r
            try {
                r = await wmt.writeTecplot(mkMne('n'), fp).then(() => ({ err: null }), (err) => ({ err }))
            }
            finally {
                restore()
            }
            try {
                assert.deepStrictEqual([r.err instanceof Error, r.err.code, r.err.message], [true, 'EINVAL', 'invalid fpNew: must be a file or not exist'])
                assert.deepStrictEqual(ls(fd), ['a.dat', 'sub'])
                assert.deepStrictEqual(ls(fdSub), [])
            }
            finally {
                fs.rmSync(fp) //先拆除連結
            }
        })

        it('a target name that only the file functions of wsemi reject: rejects with an Error, leaves no temporary file', async function() {
            let fd = mkd()
            let r = await wmt.writeTecplot(mkMne('n'), path.join(fd, 'a\ud800b.dat')).then(() => ({ err: null }), (err) => ({ err })) //孤立之代理字元(各平台)
            isErr('invalid fpNew: must not contain a lone surrogate')(r.err)
            assert.deepStrictEqual(ls(fd), [])
        })


        it('a write error in the middle of the stream rejects with its cause, keeps the old content, leaves no temporary file', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            fs.writeFileSync(fp, 'OLD CONTENT\n')

            //於寫入串流之第4次寫入時注入I/O失敗(模擬磁碟寫滿等), 檔案已建立且內容不完整
            let createWriteStream = fs.createWriteStream
            let injected = 0
            let streams = []
            fs.createWriteStream = function(fpw, opt) {
                let s = createWriteStream.call(this, fpw, opt)
                streams.push(s)
                let write = s.write.bind(s)
                let n = 0
                s.write = (...args) => {
                    n++
                    if (n === 4) {
                        injected++
                        s.destroy(new Error('injected failure'))
                    }
                    return n < 4 ? write(...args) : false
                }
                return s
            }
            try {
                //reject之原因須為注入之寫入失敗(而非其後取代暫存檔時之失敗)
                await assert.rejects(wmt.writeTecplot(mkBig('n', 60000), fp), (err) => /injected failure/.test(String(err)))
            }
            finally {
                fs.createWriteStream = createWriteStream
            }
            assert.strictEqual(injected, 1)
            assert.strictEqual(rd(fp), 'OLD CONTENT\n')
            assert.deepStrictEqual(ls(fd), ['a.dat'])
            for (let s of streams) {
                assert.ok(s.closed || s.destroyed, 'a stream is left open')
            }

            //同樣之失敗發生於不存在之目標: 不建立目標檔
            let fp2 = path.join(fd, 'b.dat')
            fs.createWriteStream = function(fpw, opt) {
                let s = createWriteStream.call(this, fpw, opt)
                let write = s.write.bind(s)
                let n = 0
                s.write = (...args) => {
                    n++
                    if (n === 4) {
                        injected++
                        s.destroy(new Error('injected failure'))
                    }
                    return n < 4 ? write(...args) : false
                }
                return s
            }
            try {
                await assert.rejects(wmt.writeTecplot(mkBig('n', 60000), fp2), (err) => /injected failure/.test(String(err)))
            }
            finally {
                fs.createWriteStream = createWriteStream
            }
            assert.strictEqual(injected, 2)
            assert.deepStrictEqual(ls(fd), ['a.dat'])
        })

        it('after a failed write the same target can be written', async function() {
            let fd = mkd()
            let fp = path.join(fd, 'a.dat')
            let bad = mkMne('n')
            bad.eles[2].nodes = null
            await assert.rejects(wmt.writeTecplot(bad, fp))
            await wmt.writeTecplot(mkMne('n'), fp)
            assert.strictEqual(rd(fp), expectSample('n'))
            assert.deepStrictEqual(ls(fd), ['a.dat'])

            //寫入(I/O)階段失敗(串流於第4次寫入時被銷毀)後亦可再寫同一目標: 先前之暫存檔已清除, 不影響下一次
            let createWriteStream = fs.createWriteStream
            let injected = 0
            fs.createWriteStream = function(fpw, opt) {
                let s = createWriteStream.call(this, fpw, opt)
                let write = s.write.bind(s)
                let n = 0
                s.write = (...args) => {
                    n++
                    if (n === 4) {
                        injected++
                        s.destroy(new Error('injected failure'))
                    }
                    return n < 4 ? write(...args) : false
                }
                return s
            }
            try {
                await assert.rejects(wmt.writeTecplot(mkBig('m', 60000), fp), (err) => /injected failure/.test(String(err)))
            }
            finally {
                fs.createWriteStream = createWriteStream
            }
            assert.strictEqual(injected, 1)
            assert.strictEqual(rd(fp), expectSample('n'))
            assert.deepStrictEqual(ls(fd), ['a.dat'])
            await wmt.writeTecplot(mkMne('m'), fp)
            assert.strictEqual(rd(fp), expectSample('m'))
            assert.deepStrictEqual(ls(fd), ['a.dat'])
        })

    })

    describe('the text is written in pieces of about 1 MB, each piece only after the piece before it has left the memory', function() {

        //lensOf, 寫出mne並記錄每次交給串流之字元數(先比次數, 逐行寫入者達數萬次), 回傳{ lens, writes }
        let lensOf = async(mne, fp) => {
            let lens = []
            let writes = 0
            let restore = hookStream((s) => {
                let write = s.write.bind(s)
                s.write = (c, ...args) => {
                    writes++
                    if (lens.length < 10) {
                        lens.push(c.length)
                    }
                    return write(c, ...args)
                }
            })
            try {
                await wmt.writeTecplot(mne, fp)
            }
            finally {
                restore()
            }
            return { lens, writes }
        }

        it('a small mesh is written at once', async function() {
            let fp = path.join(mkd(), 'a.dat')
            let { lens, writes } = await lensOf(mkMne('n'), fp)
            assert.strictEqual(writes, 1)
            assert.deepStrictEqual(lens, [expectSample('n').length])
            assert.strictEqual(rd(fp), expectSample('n'))
        })

        //滿1 MB即寫入一次, 不為下一行而多等, 亦不於恰好寫完時多寫一次(會多出一空行); 以名稱長度使起首兩行與節點行對齊, 全文恰為2 MB
        it('a piece ends with the first line that completes 1 MB; a text of exactly 2 MB takes two pieces', async function() {
            let nOf = (pad) => (2 * MB - pad - 4 * 48) / 64
            let base = expectBig('', 32000).length - 32000 * 64 - 4 * 48 //起首兩行(名稱為空)之字元數
            let pad = Math.ceil(base / 64) * 64
            let n = nOf(pad)
            assert.ok(Number.isInteger(n) && n >= 10011 && n <= 99999, String(n)) //前提: 節點數為5位數
            let name = 'a'.repeat(pad - base)
            for (let [d, exp] of [[0, [MB, MB]], [1, [MB + 1, MB]], [-1, [MB + 63, MB - 64]]]) { //起首多1字元者, 第1段隨之多1字元; 少1字元者差1字元未滿, 須再含一行
                let nm = d >= 0 ? name + 'b'.repeat(d) : name.slice(0, d)
                let fp = path.join(mkd(), 'a.dat')
                let { lens, writes } = await lensOf(mkBig(nm, n), fp)
                assert.strictEqual(writes, exp.length, `offset ${d}`)
                assert.deepStrictEqual(lens, exp, `offset ${d}`)
                sameText(rd(fp), expectBig(nm, n))
            }

            //每段各自從0計起: 恰為3 MB者為等長之3段
            let n3 = n + MB / 64
            assert.ok(n3 <= 99999, String(n3)) //前提同上
            let fp3 = path.join(mkd(), 'a.dat')
            let { lens } = await lensOf(mkBig(name, n3), fp3)
            assert.deepStrictEqual(lens, [MB, MB, MB])
        })

        it('several meshes of the same file share the pieces, the order is kept', async function() {
            let fp = path.join(mkd(), 'a.dat')
            let { writes } = await lensOf([mkBig('p', 20000), mkMne('q'), mkBig('r', 20000)], fp)
            assert.strictEqual(writes, 3)
            let body = (c) => c.slice(HEAD.length + 1) //表頭只有一次
            sameText(rd(fp), `${HEAD}\n${body(expectBig('p', 20000))}${body(expectSample('q'))}${body(expectBig('r', 20000))}`)
        })

        //替身只使寫入變慢(每次寫入延後20毫秒, 逾10次後不再延後), 內容照常寫到真實檔案
        it('with a very slow disk, the text waiting to be written stays about one piece, not the whole output', async function() {
            let fp = path.join(mkd(), 'a.dat')
            let maxPending = 0
            let slow = 0
            let restore = hookStream((s) => {
                let _write = s._write.bind(s)
                s._writev = null //不併為一次寫出
                s._write = (c, enc, cb) => {
                    if (slow < 10) {
                        slow++
                        setTimeout(() => _write(c, enc, cb), 20)
                        return
                    }
                    _write(c, enc, cb)
                }
                let write = s.write.bind(s)
                s.write = (...args) => {
                    let r = write(...args)
                    maxPending = Math.max(maxPending, s.writableLength)
                    return r
                }
            })
            let mne = mkBig('n', 80000)
            let cExp = expectBig('n', 80000)
            assert.ok(cExp.length > 4.8 * MB) //前提: 全文遠大於一段
            try {
                await wmt.writeTecplot(mne, fp)
            }
            finally {
                restore()
            }
            assert.ok(slow >= 5, `slow writes: ${slow}`) //前提: 確曾受延後
            assert.ok(maxPending >= MB && maxPending <= MB + 64, `pending: ${maxPending}`)
            sameText(rd(fp), cExp)
        })

        //countLines, 執行期間計算組成節點列與元素列之次數(每列自數值之副本取一次子陣列), 供判定其後之內容有沒有被組成
        let countLines = async(fun) => {
            let proto = Object.getPrototypeOf(Float64Array.prototype)
            let subarray = proto.subarray
            let n = 0
            proto.subarray = function(...args) {
                if (this instanceof Float64Array) {
                    n++
                }
                return subarray.apply(this, args)
            }
            try {
                await fun()
            }
            finally {
                proto.subarray = subarray
            }
            return n
        }

        //等候置於寫入之前: 前一段寫入磁碟期間即組成下一段(兩者可重疊), 而該段於前一段寫出後才交給串流; 以事件圈之輪數延後每次寫入, 不計時
        it('the next piece is composed while the piece before it is being written, and given to the stream only after that', async function() {
            let fp = path.join(mkd(), 'a.dat')
            let nLine = 0
            let given = [] //每次交給串流時尚未寫出之位元組數
            let composed = [] //每段寫入磁碟完成之前已組成之總列數
            let restore = hookStream((s) => {
                let _write = s._write.bind(s)
                s._writev = null //不併為一次寫出
                s._write = (c, enc, cb) => {
                    let k = 0
                    let wait = () => {
                        k++
                        if (k < 50) {
                            setImmediate(wait)
                            return
                        }
                        composed.push(nLine)
                        _write(c, enc, cb)
                    }
                    setImmediate(wait)
                }
                let write = s.write.bind(s)
                s.write = (...args) => {
                    given.push(s.writableLength)
                    return write(...args)
                }
            })
            let proto = Object.getPrototypeOf(Float64Array.prototype)
            let subarray = proto.subarray
            proto.subarray = function(...args) {
                nLine++
                return subarray.apply(this, args)
            }
            try {
                await wmt.writeTecplot(mkBig('n', 60000), fp)
            }
            finally {
                proto.subarray = subarray
                restore()
            }
            assert.deepStrictEqual(given, [0, 0, 0, 0])
            assert.strictEqual(composed.length, 4)
            assert.ok(composed[0] > 32000 && composed[0] <= 2 * 16384 && composed[1] > 48000 && composed[1] <= 3 * 16384, `lines composed: ${composed.join(', ')}`) //1 MB約為16384列: 第k段寫完之前, 第k+1段已組成而第k+2段尚未開始
            assert.deepStrictEqual(composed.slice(2), [60004, 60004])
            sameText(rd(fp), expectBig('n', 60000))
        })

        //串流之上限由wsemi與Node決定: 調高至從未要求等候時, 仍須讓計時器與其他工作得到執行
        it('there is a turn of the event loop before each piece, also when the stream never asks to wait', async function() {
            let fp = path.join(mkd(), 'a.dat')
            let turn = 0
            let bStop = false
            let next = () => {
                turn++
                if (!bStop) {
                    setImmediate(next)
                }
            }
            let turns = []
            let rs = []
            let createWriteStream = fs.createWriteStream
            fs.createWriteStream = function(f, o) {
                let s = createWriteStream.call(this, f, { ...o, highWaterMark: 1024 * MB })
                let write = s.write.bind(s)
                s.write = (...args) => {
                    turns.push(turn)
                    let r = write(...args)
                    rs.push(r)
                    return r
                }
                return s
            }
            setImmediate(next)
            try {
                await wmt.writeTecplot(mkBig('n', 60000), fp)
            }
            finally {
                bStop = true
                fs.createWriteStream = createWriteStream
            }
            assert.deepStrictEqual(rs, [true, true, true, true]) //前提: 串流從未要求等候
            assert.ok(turns[0] < turns[1] && turns[1] < turns[2] && turns[2] < turns[3], `turns: ${turns.join(', ')}`)
            sameText(rd(fp), expectBig('n', 60000))
        })

        //共80004列, 每段約16384列: 第k次寫入失敗者, 至多再組成當時已在組成之第k+1段
        it('after the stream has failed, the rest of the text is not composed', async function() {
            let ENOSPC = () => Object.assign(new Error('ENOSPC: injected'), { code: 'ENOSPC' })
            for (let k of [1, 2]) {
                let fd = mkd()
                let fp = path.join(fd, 'a.dat')
                fs.writeFileSync(fp, 'OLD', 'utf8')
                let n = 0
                let restore = hookStream((s) => {
                    let _write = s._write.bind(s)
                    s._writev = null
                    s._write = (c, enc, cb) => {
                        n++
                        if (n === k) {
                            setImmediate(cb, ENOSPC())
                            return
                        }
                        _write(c, enc, cb)
                    }
                })
                let nLine = 0
                try {
                    nLine = await countLines(() => assert.rejects(wmt.writeTecplot(mkBig('n', 80000), fp), (err) => err instanceof Error && err.code === 'ENOSPC'))
                }
                finally {
                    restore()
                }
                assert.strictEqual(n, k) //其後各段未交給磁碟
                assert.ok(nLine > (k - 1) * 16384 && nLine <= (k + 1) * 16384, `write ${k} failed: ${nLine} lines composed`)
                assert.strictEqual(rd(fp), 'OLD')
                assert.deepStrictEqual(ls(fd), ['a.dat'])
            }

            //開檔失敗(上層資料夾不存在, 實際之檔案系統)
            let fd = mkd()
            let nLine = await countLines(() => assert.rejects(wmt.writeTecplot(mkBig('n', 80000), path.join(fd, 'new', 'a.dat')), (err) => err.code === 'ENOENT'))
            assert.ok(nLine <= 2 * 16384, `no folder: ${nLine} lines composed`)

            //對照: 未失敗者全部組成
            assert.strictEqual(await countLines(() => wmt.writeTecplot(mkBig('n', 80000), path.join(fd, 'a.dat'))), 80004)
        })

        //寫出期間會讓出事件圈: 寫出之內容為呼叫當下之資料, 呼叫端其後之改動不得未經檢測而寫入檔案
        it('the data is that of the moment of the call: changes made while the file is being written are not written', async function() {
            let fp = path.join(mkd(), 'a.dat')
            let mne = mkBig('n', 60000)
            let mne2 = mkBig('m', 20000) //輪到此網格之前已等候過寫出
            let mnes = [mne, mne2]
            let pm = wmt.writeTecplot(mnes, fp)
            mne2.nodes[0].x = 'abc'
            mne2.nodes[19999].mat = 5
            mne2.eles[3].nodes[7] = 999999
            mne.name = 'changed'
            mne.nodes[0].x = 'abc'
            mne.nodes[59999].z = null
            mne.nodes[59998] = null
            mne.eles[3].nodes[7] = 999999
            mne.eles[2].nodes.push(1)
            mne.nodes.length = 59999
            mne.eles.push(null)
            mnes.push({})
            await pm
            sameText(rd(fp), `${expectBig('n', 60000)}${expectBig('m', 20000).slice(HEAD.length + 1)}`) //表頭只有一次
        })

        it('the folder of the target does not exist, output of several pieces: rejects with ENOENT, no unhandled rejection', async function() {
            let fd = mkd()
            let ers = []
            let onEr = (err) => {
                ers.push(err)
            }
            process.on('unhandledRejection', onEr)
            try {
                await assert.rejects(wmt.writeTecplot(mkBig('n', 60000), path.join(fd, 'new', 'a.dat')), (err) => err instanceof Error && err.code === 'ENOENT')
                await new Promise((resolve) => setImmediate(resolve))
            }
            finally {
                process.removeListener('unhandledRejection', onEr)
            }
            assert.strictEqual(ers.length, 0)
            assert.deepStrictEqual(ls(fd), [])
        })

    })

})
