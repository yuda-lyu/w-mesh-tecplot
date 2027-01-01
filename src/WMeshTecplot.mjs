import path from 'path'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import size from 'lodash-es/size.js'
import join from 'lodash-es/join.js'
import isestr from 'wsemi/src/isestr.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isarr1 from 'wsemi/src/isarr1.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import genTmpFilePath from 'wsemi/src/genTmpFilePath.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import fsRenameFileSafe from 'wsemi/src/fsRenameFileSafe.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import fsBuildWriteStreamText from 'wsemi/src/fsBuildWriteStreamText.mjs'


//每個元素(brick)使用之節點數, ZONE列之ET=brick為8節點
let NODES_PER_ELE = 8

//ZONE標題不得含之字元: 雙引號(標題以雙引號括住, 雙引號會提早結束標題而使其後文字被當成ZONE參數)、反斜線(Tecplot文字之跳脫字元, 結尾之反斜線會跳脫收尾之雙引號)、控制字元(含換行, 會把ZONE列拆成多行)
let RE_BAD_NAME = /[\x00-\x1f\x7f"\\]/ // eslint-disable-line no-control-regex

//每累積此字元數(含換行)才寫入串流一次
let CHUNK = 1024 * 1024


/**
 * 讀取Tecplot的ASCII檔(尚待開發)
 *
 * 本函數尚未實作，不讀檔、不輸出至console，一律reject Error('readTecplot is not implemented')，不以resolve(null)假裝讀取成功
 *
 * @param {String} fpDat 輸入檔案位置字串(尚待開發，目前不使用)
 * @param {String} [name] 輸入名稱字串(尚待開發，目前不使用)
 * @param {String} [fpOut] 輸入輸出檔案位置字串(尚待開發，目前不使用)
 * @return {Promise} 回傳Promise，一律reject Error('readTecplot is not implemented')
 * @example
 *
 * readTecplot('{path of file}')
 *     .catch((err) => {
 *         console.log(err.message)
 *         // => readTecplot is not implemented
 *     })
 *
 */
async function readTecplot(fpDat, name, fpOut) {

    throw new Error('readTecplot is not implemented')

}


//檢測單一mne(於開檔前, 無效即throw Error; 訊息只帶參數名、索引與種類, 不回顯輸入值), 回傳已檢測之{ name, nodes, eles }供寫出時使用(name、nodes、eles各只讀取一次)
function chkMne(mne, i) {
    let nm = `mnes[${i}]`

    //name, 須為有效字串, 且不得含會破壞ZONE列之字元
    let name = get(mne, 'name', '')
    if (!isestr(name)) {
        throw new Error(`invalid ${nm}.name: must be a non-empty string`)
    }
    if (RE_BAD_NAME.test(name)) {
        throw new Error(`invalid ${nm}.name: must be a single-line string without double quotes, backslashes or control characters`)
    }

    //nodes, 非空陣列以isarr1判定, 不用isearr: 其對只有一個元素而該元素為null、{}、''等之陣列回false, 會把「元素無效」誤報為「不是陣列」
    let nodes = get(mne, 'nodes', [])
    if (!isarr1(nodes)) {
        throw new Error(`invalid ${nm}.nodes: must be a non-empty array`)
    }

    //eles
    let eles = get(mne, 'eles', [])
    if (!isarr1(eles)) {
        throw new Error(`invalid ${nm}.eles: must be a non-empty array`)
    }

    //nd, ne
    let nd = size(nodes)
    let ne = size(eles)

    //nodes, x,y,z須為有效數字(不得缺漏, 不得以0取代, null會使欄位消失而錯位); mat,type缺漏時預設0, 有給則須為有效數字
    for (let j = 0; j < nd; j++) {
        let node = nodes[j]
        for (let k of ['x', 'y', 'z']) {
            if (!isenum(get(node, k))) {
                throw new Error(`invalid ${nm}.nodes[${j}].${k}: must be a valid number`)
            }
        }
        for (let k of ['mat', 'type']) {
            let v = get(node, k)
            if (v !== undefined && !isenum(v)) {
                throw new Error(`invalid ${nm}.nodes[${j}].${k}: must be a valid number`)
            }
        }
    }

    //eles, nodes須為NODES_PER_ELE個節點編號(1開頭, 不得超過本zone之節點數)
    for (let j = 0; j < ne; j++) {
        let vs = get(eles[j], 'nodes')
        if (!isarr(vs) || size(vs) !== NODES_PER_ELE) {
            throw new Error(`invalid ${nm}.eles[${j}].nodes: must be an array of ${NODES_PER_ELE} node numbers`)
        }
        for (let k = 0; k < NODES_PER_ELE; k++) {
            if (!iseint(vs[k], { min: 1, max: nd })) {
                throw new Error(`invalid ${nm}.eles[${j}].nodes[${k}]: must be a node number (an integer from 1 to the number of nodes)`)
            }
        }
    }

    return { name, nodes, eles }
}


//複製單一已檢測之mne(chkMne之回傳)為數值陣列, 數字字串轉為數字, mat、type缺漏者為0; 寫出時只用此副本: 寫出期間會讓出事件圈, 若再讀原物件, 呼叫端於其間之改動即未經檢測而寫入檔案
function copyMne({ name, nodes, eles }) {
    let nd = size(nodes)
    let ne = size(eles)

    //vns, 各節點依序為x,y,z,mat,type
    let vns = new Float64Array(5 * nd)
    for (let j = 0; j < nd; j++) {
        // => node {
        //   indn: 5859,
        //   key: '23-95-1',
        //   x: 313850,
        //   y: 2732050,
        //   z: -20,
        //   mat: 1,
        //   active: 0
        // }
        let node = nodes[j]
        vns[5 * j] = Number(get(node, 'x'))
        vns[5 * j + 1] = Number(get(node, 'y'))
        vns[5 * j + 2] = Number(get(node, 'z'))
        vns[5 * j + 3] = Number(get(node, 'mat', 0))
        vns[5 * j + 4] = Number(get(node, 'type', 0))
    }

    //ves, 各元素依序為NODES_PER_ELE個節點編號
    let ves = new Float64Array(NODES_PER_ELE * ne)
    for (let j = 0; j < ne; j++) {
        // => ele {
        //   inde: 2136,
        //   nodes: [
        //      53023,  53285,
        //      53286,  53024,
        //     131885, 132147,
        //     132148, 131886
        //   ],
        //   mat: 4
        // }
        let vs = get(eles[j], 'nodes')
        for (let k = 0; k < NODES_PER_ELE; k++) {
            ves[NODES_PER_ELE * j + k] = Number(vs[k])
        }
    }

    return { name, nd, ne, vns, ves }
}


//依序產生檔案之各行(不含換行), ds為各mne之副本(copyMne之回傳)
function* genLines(ds) {
    yield `TITLE = "Mesh" VARIABLES = "X", "Y", "Z", "M", "TYPE"`
    for (let { name, nd, ne, vns, ves } of ds) {
        yield `ZONE T="${name}",N=${nd}, E=${ne}, F=fepoint, ET=brick`
        for (let j = 0; j < nd; j++) {
            yield join(vns.subarray(5 * j, 5 * (j + 1)), ' ')
        }
        for (let j = 0; j < ne; j++) {
            yield join(ves.subarray(NODES_PER_ELE * j, NODES_PER_ELE * (j + 1)), ' ')
        }
    }
}


//讓出事件圈一次
let nextTurn = () => new Promise((resolve) => setImmediate(resolve))


/**
 * 輸出數據至Tecplot檔案
 *
 * 全部檢測(含輸出檔案路徑與各mne之name、nodes、eles內容)先於開檔，無效即throw Error(reject)，不建立任何檔案、不動既有輸出檔，錯誤訊息只帶參數名、索引與種類，不回顯輸入值；檢測順序為(1)mnes形狀、(2)fpOut、(3)起各mne依序，故fpOut與mne皆無效時回fpOut之訊息；各mne之name、nodes、eles只讀取一次，寫出用的即為檢測過之值：
 * (1)mnes須為非空物件或非空陣列，訊息'invalid mnes: must be a non-empty object or array'
 * (2)fpOut須為非空且非純空白字串、不含NUL，不得為既存資料夾或以'/'、'\'結尾，訊息'invalid fpOut: must be a non-empty string'、'invalid fpOut: must be a non-blank string'、'invalid fpOut: must not contain a NUL character'、'invalid fpOut: must be a file path'；Windows上路徑之任一段名稱不得以點或半形空白結尾，亦不得為不帶副檔名之保留名(如nul、con；nul.txt可用)，訊息'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'；檔名不得含控制字元或<>:"|?*，訊息'invalid fpOut: must not contain a name with control characters or <>:"|?*'，上層資料夾名亦同，訊息'invalid fpOut: must not contain a parent folder name with control characters or <>:"|?*'。相對路徑依呼叫當時之工作目錄解讀，呼叫後再改變工作目錄不影響
 * (3)各mne之name須為非空字串(訊息'invalid mnes[i].name: must be a non-empty string')，且不得含雙引號、反斜線與控制字元(含換行)，否則會破壞ZONE列，訊息'invalid mnes[i].name: must be a single-line string without double quotes, backslashes or control characters'(Tecplot文字之跳脫規則無法於本機驗證，故拒收而不跳脫)
 * (4)各mne之nodes與eles須為非空陣列，訊息'invalid mnes[i].nodes: must be a non-empty array'、'invalid mnes[i].eles: must be a non-empty array'(convertColumn對空陣列所回之空結果亦拒收，呼叫端須自行略過)
 * (5)各node之x、y、z須為有效數字(數字或十進位數字字串，去頭尾空白後轉為數字再寫出，以雙精度浮點數表示，有效位數超過者寫出最接近之值；缺漏、null、NaN、Infinity、非數字字串、布林、物件等無效，缺漏不以0取代，null不得使欄位消失而錯位)，訊息'invalid mnes[i].nodes[j].x: must be a valid number'
 * (6)各node之mat、type缺漏(undefined)時寫入0，有給則須為有效數字(數字字串轉為數字再寫出)，訊息'invalid mnes[i].nodes[j].mat: must be a valid number'
 * (7)各ele之nodes須為8個節點編號之一般陣列(缺漏、個數不符、型別化陣列如Int32Array皆無效)，各節點編號須為1至該mne之節點數之整數(整數字串亦可)，訊息'invalid mnes[i].eles[j].nodes: must be an array of 8 node numbers'、'invalid mnes[i].eles[j].nodes[k]: must be a node number (an integer from 1 to the number of nodes)'
 *
 * 輸入多個物件時，各物件依序寫成同一檔案內之各個ZONE。
 *
 * 整檔取代：先寫入同資料夾之暫存檔(檔名以輸出檔名起首〔過長者截短，含暫存檔名不接受之字元者不帶此前綴〕，副檔名為.tmp)，完整寫完並關閉後才以rename取代輸出檔，寫入失敗(含寫入階段之同步例外)或取代失敗則結束串流並刪除暫存檔，輸出檔維持原狀(原有內容或不存在)，不截斷既有檔、不留半份檔案，且寫入串流必結束；fpOut為連結(符號連結、junction)時無法取代，於全部檢測之後、開暫存檔之前即reject
 *
 * 寫出之內容為呼叫當下之資料：數值於第一次等候寫出之前即已複製，呼叫後再改動mnes之內容不影響輸出檔。輸出文字每滿約1MB寫入一次，前面之內容寫出後才續，故等待寫出之文字不隨輸出檔之大小增加
 *
 * 寫入(I/O)失敗時reject帶code之Error(wsemi之fs系函數所回報，如code為'ENOENT'、'EPERM'；fpOut為連結者code為'EINVAL')，訊息不帶輸入值；檢測失敗時reject Error；輸入資料之存取器(getter)於寫入階段拋錯者，以其所拋之值原樣reject(不論何值，含null與undefined)
 *
 * @param {Object|Array} mnes 輸入數據物件或陣列，輸入物件須包含name、nodes、eles，輸入陣列時則各元素為物件(name、nodes、eles)，nodes各元素為{x,y,z,mat,type}，eles各元素為{nodes}(8個節點編號，1開頭)
 * @param {String} fpOut 輸入儲存檔案位置字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}(目前未使用)
 * @return {Promise} 回傳Promise，resolve回傳undefined(檔案已寫完且已取代輸出檔)，reject回傳Error(唯輸入資料之存取器所拋之值原樣回傳)
 * @example
 *
 * let name = 'abc'
 * let nodes = [...]
 * let eles = [...]
 * let fpOut = '{path of file}'
 *
 * console.log('writing...')
 * writeTecplot({ name, nodes, eles }, fpOut)
 *     .then((r) => {
 *         console.log('finish.')
 *     })
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function writeTecplot(mnes, fpOut, opt = {}) {

    // let t = `

    //     TITLE = "Mesh" VARIABLES = "X", "Y", "Z", "M", "V"
    //     ZONE N=16, E=2, F=fepoint, ET=brick
    //     0 0 0 1 99.1
    //     1 0 0 1 99.1
    //     1 1 0 1 99.1
    //     0 1 0 1 99.1
    //     0 0 1 1 99.1
    //     1 0 1 1 99.1
    //     1 1 1 1 99.1
    //     0 1 1 1 199.1

    //     1 0 0.3 2 99.1
    //     2 0 0.3 2 99.1
    //     2 1 0.3 2 99.1
    //     1 1 0.3 2 99.1
    //     1 0 1.3 2 99.1
    //     2 0 1.3 2 99.1
    //     2 1 1.3 2 99.1
    //     1 1 1.3 2 199.1

    //     1 2 3 4 5 6 7 8
    //     9 10 11 12 13 14 15 16

    // `

    //check
    if (!iseobj(mnes) && !isarr1(mnes)) {
        throw new Error(`invalid mnes: must be a non-empty object or array`)
    }
    if (iseobj(mnes)) {
        mnes = [mnes]
    }

    //check fpOut
    let msg = chkPath(fpOut, 'fpOut', { nonBlank: true })
    if (msg !== '') {
        throw new Error(msg)
    }
    if (/[\\/]$/.test(fpOut) || fsIsFolder(fpOut)) {
        throw new Error(`invalid fpOut: must be a file path`)
    }

    //fpAbs, 名稱檢測、暫存檔與取代皆用同一解析後路徑(fpOut含..時, 以未解析之路徑取代會多建中間資料夾或失敗)
    let fpAbs = path.resolve(fpOut)

    //check fpOut, 名稱不為Windows所接受者: 不檢測亦會於取代時失敗, 惟已寫完整份暫存檔
    let msgName = chkPath(fpAbs, 'fpOut', { winName: true })
    if (msgName !== '') {
        throw new Error(msgName)
    }

    //check each mne, 全部檢測先於開檔(無效時不建立任何檔案, 不動既有輸出檔), ps為已檢測之{ name, nodes, eles }, 寫出時只用ps(檢測值即使用值)
    let ps = []
    each(mnes, (mne, i) => {
        ps.push(chkMne(mne, i))
    })

    //check fpAbs, 為連結或資料夾者無法取代, 不先判則寫完整份暫存檔才失敗(訊息與代碼同取代時之失敗); 於此之後才改變者由取代時再判
    let kind = get(fsGetEntryKind(fpAbs), 'success')
    if (kind === 'link' || kind === 'folder') {
        let e = new Error(`invalid fpNew: must be a file or not exist`)
        e.code = kind === 'link' ? 'EINVAL' : 'EISDIR'
        throw e
    }

    //fpTmp, 與輸出檔同資料夾(同磁碟, rename才為原子取代)
    //檔名由genTmpFilePath截短前綴, 使輸出檔名接近單段上限(255)者亦寫得出; 不可改為「輸出檔名+隨機碼」相接(會超過上限)
    let fpTmp = genTmpFilePath('tmp', { fd: path.dirname(fpAbs), prefix: `${path.basename(fpAbs)}.` })

    //fsBuildWriteStreamText
    let bdw = fsBuildWriteStreamText()

    //create
    let pm = bdw.create(fpTmp)

    //bFail, 串流是否已失敗
    let bFail = false
    pm.catch(() => {
        bFail = true
    })

    //put, 寫入一段文字, 前一段寫出後才寫入, 故待寫之內容至多一段; 回傳可否續寫, 串流已失敗者為false(其write不動作亦不拋錯)
    //  於寫入之前(而非之後)等候, 使組成下一段與寫出前一段同時進行: 寫入後即等候者, 磁碟較慢時耗時為兩者相加
    //  drain於不須等候時(前次write回true, 待寫量未達串流之上限)立即落定, 故另讓出事件圈: ①否則組成全部內容期間, 計時器與其他工作皆得不到執行 ②串流失敗時drain之落定早於pm之拒絕, 讓出之後才看得到bFail
    let put = async (c) => {
        await bdw.drain()
        await nextTurn()
        bdw.write(c)
        return !bFail
    }

    //write, 每累積CHUNK個字元才寫入一次: 逐行寫入會為每一行各留一筆待寫之紀錄, 不等候則整份輸出都留在記憶體
    //  等候期間讓出事件圈, 故於第一次等候之前(與呼叫同一輪)先以copyMne複製全部數值
    //  串流已失敗者不再組成其餘內容(不離開即空轉至全部組完), 錯誤由下方之await pm取得
    //  寫入階段若同步拋錯(如輸入之存取器、串流之write)亦不使例外直接跳出, 改走下方同一條清理路徑(結束串流、刪除暫存檔、再拋出)
    //  bErr記是否失敗, 不以err之值判斷: 拋出之值可為null、undefined等(如輸入之存取器所拋), 以值判斷會把寫了一半之檔當成完成而取代輸出檔
    let bErr = false
    let err
    try {
        let ts = []
        let n = 0
        for (let t of genLines(ps.map((p) => copyMne(p)))) {
            ts.push(t)
            n += t.length + 1
            if (n >= CHUNK) {
                let c = join(ts, '\n')
                ts = []
                n = 0
                if (!await put(c)) {
                    break
                }
            }
        }
        if (n > 0) {
            await put(join(ts, '\n'))
        }
    }
    catch (e) {
        bErr = true
        err = e
    }

    //end, 須待stream關閉後才能取代輸出檔或刪除暫存檔
    let pmEnd = bdw.end()
    // console.log('bdw.end')

    //await, 開檔或寫入失敗時pm為reject(同步拋錯已記於err者優先)
    try {
        await pm
    }
    catch (e) {
        if (!bErr) {
            bErr = true
            err = e
        }
    }
    await pmEnd

    //寫入失敗, 刪除暫存檔(輸出檔不動)
    if (bErr) {
        fsDeleteFileSafe(fpTmp)
        throw err
    }

    //取代輸出檔, 失敗(含占用, 輸出檔為資料夾或連結)則刪除暫存檔(輸出檔不動)
    let r = fsRenameFileSafe(fpTmp, fpAbs, { overwrite: true })
    if (r.error) {
        fsDeleteFileSafe(fpTmp)
        throw r.error instanceof Error ? r.error : new Error(r.error) //引數無效者(如名稱含孤立之代理字元)為說明字串
    }

}


/**
 * 讀寫Tecplot的ASCII檔檔
 *
 * @return {Object} 回傳物件，其內有readTecplot與writeTecplot函式
 * @example
 *

 * let name = 'abc'
 * let nodes = [...]
 * let eles = [...]
 * let fpOut = '{path of file}'
 *
 * WMeshTecplot.writeTecplot({ name, nodes, eles }, fpOut)
 *     .then((r) => {
 *         console.log('finish.')
 *     })
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
let WMeshTecplot = {
    readTecplot,
    writeTecplot,
}


export default WMeshTecplot
