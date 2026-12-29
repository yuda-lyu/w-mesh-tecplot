import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import isenum from 'wsemi/src/isenum.mjs'


/**
 * 將柱狀(box)元素陣列轉換為Tecplot brick所需之節點與元素資料
 *
 * 各輸入元素以中心點(x、y、z)與長寬高(dx、dy、dz)展開為8個角節點，節點與元素皆帶有材料mat與類型type。
 *
 * 數字字串以雙精度浮點數表示(有效位數超過者取最接近之值，如'9007199254740993'為9007199254740992)。輸入空陣列所得之空結果不能直接交給writeTecplot寫出(其nodes與eles須為非空陣列)，呼叫端須自行略過
 *
 * 輸入檢測(同步，無效即throw Error，不回傳部分結果，訊息只帶參數名與索引、不回顯輸入值)：
 * (1)eles須為陣列(可為空陣列，回傳空nodes與空eles)，訊息'invalid eles: must be an array'；各元素須為物件，訊息'invalid eles[i]: must be an object'
 * (2)各元素之x、y、z、dx、dy、dz須為有效數字(數字或十進位數字字串，去頭尾空白後轉為數字再運算；缺漏、null、NaN、Infinity、非數字字串、布林、物件等無效，缺漏不以0取代)，訊息'invalid eles[i].x: must be a valid number'
 * (3)各元素之mat、type缺漏(undefined)時為0，有給則須為有效數字(數字字串轉為數字)，訊息'invalid eles[i].mat: must be a valid number'
 *
 * @param {Array} eles 輸入元素物件陣列，各元素含x、y、z、dx、dy、dz(有效數字)與mat、type(有效數字，缺漏為0)
 * @return {Object} 回傳物件，含nodes(節點物件陣列，各含x、y、z、mat、type，皆為數字)與eles(元素物件陣列，各含nodes節點索引陣列、mat、type)
 * @example
 *
 * let r = convertColumn([{ x: 0, y: 0, z: 0, dx: 1, dy: 1, dz: 1, mat: 1, type: 0 }])
 * // => { nodes: [...], eles: [...] }
 *
 */
function convertColumn(eles) {

    //check
    if (!Array.isArray(eles)) {
        throw new Error(`invalid eles: must be an array`)
    }

    //ns, es
    let ns = []
    let es = []

    //getNum, 取得有效數字並轉為數字(檢測之值即使用之值, 數字字串不得再以字串參與運算); 缺漏(undefined)時, 有給預設值dv者取dv, 否則視為無效, 不以0取代
    let getNum = (ele, k, i, dv) => {
        let v = get(ele, k)
        if (v === undefined && dv !== undefined) {
            return dv
        }
        if (!isenum(v)) {
            throw new Error(`invalid eles[${i}].${k}: must be a valid number`)
        }
        return Number(v)
    }

    //addNode
    let addNode = (_n) => {
        let x = get(_n, 0, 0)
        let y = get(_n, 1, 0)
        let z = get(_n, 2, 0)
        let mat = get(_n, 3, 0)
        let type = get(_n, 4, 0)
        let n = {
            x,
            y,
            z,
            mat,
            type,
        }
        ns.push(n)
        return ns.length
    }

    //addEle
    let addEle = (ele, i) => {

        //check
        if (ele === null || typeof ele !== 'object' || Array.isArray(ele)) {
            throw new Error(`invalid eles[${i}]: must be an object`)
        }

        //params
        let xc = getNum(ele, 'x', i)
        let yc = getNum(ele, 'y', i)
        let zc = getNum(ele, 'z', i)
        let dx = getNum(ele, 'dx', i)
        let dy = getNum(ele, 'dy', i)
        let dz = getNum(ele, 'dz', i)
        let mat = getNum(ele, 'mat', i, 0)
        let type = getNum(ele, 'type', i, 0)

        //min and max
        let xmin = xc - dx / 2
        let xmax = xc + dx / 2
        let ymin = yc - dy / 2
        let ymax = yc + dy / 2
        let zmin = zc - dz / 2
        let zmax = zc + dz / 2

        //n and ind, 皆預設提供mat與type
        let n1 = [xmin, ymin, zmin, mat, type]
        let ind1 = addNode(n1)
        let n2 = [xmax, ymin, zmin, mat, type]
        let ind2 = addNode(n2)
        let n3 = [xmax, ymax, zmin, mat, type]
        let ind3 = addNode(n3)
        let n4 = [xmin, ymax, zmin, mat, type]
        let ind4 = addNode(n4)
        let n5 = [xmin, ymin, zmax, mat, type]
        let ind5 = addNode(n5)
        let n6 = [xmax, ymin, zmax, mat, type]
        let ind6 = addNode(n6)
        let n7 = [xmax, ymax, zmax, mat, type]
        let ind7 = addNode(n7)
        let n8 = [xmin, ymax, zmax, mat, type]
        let ind8 = addNode(n8)

        //nodes
        let nodes = [ind1, ind2, ind3, ind4, ind5, ind6, ind7, ind8]

        //push
        es.push({
            nodes,
            mat,
            type,
        })

    }

    //addEle
    each(eles, (ele, i) => {
        addEle(ele, i)
    })

    return {
        nodes: ns,
        eles: es,
    }
}


export default convertColumn
