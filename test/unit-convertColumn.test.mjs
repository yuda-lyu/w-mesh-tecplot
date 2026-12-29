import assert from 'assert'
import fs from 'fs'
import path from 'path'
import convertColumn from '../src/convertColumn.mjs'
import wmt from '../src/WMeshTecplot.mjs'


//isErr, 斷言拋出之值為Error且訊息全文相同(訊息規格: 帶參數名與索引, 不回顯輸入值)
let isErr = (msg) => {
    return (err) => {
        assert.ok(err instanceof Error, 'should throw an Error')
        assert.strictEqual(err.message, msg)
        return true
    }
}

//mkEle, 取得一個合法之柱狀元素(中心(10,20,30), 長寬高(2,4,6))
let mkEle = () => {
    return { x: 10, y: 20, z: 30, dx: 2, dy: 4, dz: 6, mat: 3, type: 5 }
}

//BAD_NUMS, 無效之數字(x、y、z、dx、dy、dz須為有效數字, 缺漏不得以0取代; mat、type缺漏為0, 有給則須為有效數字)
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
    ['Infinity string', 'Infinity'],
    ['true string', 'true'],
    ['true', true],
    ['false', false],
    ['object', {}],
    ['array', [1]],
    ['BigInt', 10n],
    ['Number object', new Number(1)], // eslint-disable-line no-new-wrappers
]


describe('convertColumn', function() {

    describe('valid input: the result is unchanged', function() {

        it('one element: the 8 corners in the brick order, node numbers 1 to 8, mat and type of the element on nodes and element', function() {
            //中心(10,20,30), 長寬高(2,4,6): x 9~11, y 18~22, z 27~33; 角點依brick順序: 下層(z小)逆時針, 再上層
            let r = convertColumn([mkEle()])
            assert.deepStrictEqual(r, {
                nodes: [
                    { x: 9, y: 18, z: 27, mat: 3, type: 5 },
                    { x: 11, y: 18, z: 27, mat: 3, type: 5 },
                    { x: 11, y: 22, z: 27, mat: 3, type: 5 },
                    { x: 9, y: 22, z: 27, mat: 3, type: 5 },
                    { x: 9, y: 18, z: 33, mat: 3, type: 5 },
                    { x: 11, y: 18, z: 33, mat: 3, type: 5 },
                    { x: 11, y: 22, z: 33, mat: 3, type: 5 },
                    { x: 9, y: 22, z: 33, mat: 3, type: 5 },
                ],
                eles: [{ nodes: [1, 2, 3, 4, 5, 6, 7, 8], mat: 3, type: 5 }],
            })
        })

        it('several elements: node numbers continue (9 to 16 for the second)', function() {
            let e2 = { x: 0, y: 0, z: 0, dx: 1, dy: 1, dz: 1, mat: 7, type: 8 }
            let r = convertColumn([mkEle(), e2])
            assert.strictEqual(r.nodes.length, 16)
            assert.deepStrictEqual(r.eles.map((e) => e.nodes), [[1, 2, 3, 4, 5, 6, 7, 8], [9, 10, 11, 12, 13, 14, 15, 16]])
            assert.deepStrictEqual(r.nodes[8], { x: -0.5, y: -0.5, z: -0.5, mat: 7, type: 8 })
            assert.deepStrictEqual(r.nodes[14], { x: 0.5, y: 0.5, z: 0.5, mat: 7, type: 8 })
            assert.deepStrictEqual(r.eles[1], { nodes: [9, 10, 11, 12, 13, 14, 15, 16], mat: 7, type: 8 })
        })

        it('negative and decimal values; mat and type missing are 0; other keys are ignored', function() {
            let r = convertColumn([{ x: -10.5, y: 0.25, z: -3, dx: 0.5, dy: 2.5, dz: 1, other: 'z' }])
            assert.deepStrictEqual(r.nodes[0], { x: -10.75, y: -1, z: -3.5, mat: 0, type: 0 })
            assert.deepStrictEqual(r.nodes[6], { x: -10.25, y: 1.5, z: -2.5, mat: 0, type: 0 })
            assert.deepStrictEqual(r.eles, [{ nodes: [1, 2, 3, 4, 5, 6, 7, 8], mat: 0, type: 0 }])
        })

        it('an empty array gives empty nodes and eles, which writeTecplot does not accept', async function() {
            let r = convertColumn([])
            assert.deepStrictEqual(r, { nodes: [], eles: [] })
            let fpOut = path.resolve('./test/_tmp/unit-convertColumn-not-exist/a.dat')
            await assert.rejects(wmt.writeTecplot({ name: 'n', ...r }, fpOut), isErr('invalid mnes[0].nodes: must be a non-empty array'))
            assert.ok(!fs.existsSync(path.dirname(fpOut)))
        })

        it('a value is a double-precision number: a string with more digits gives the nearest one', function() {
            let r = convertColumn([{ ...mkEle(), x: '9007199254740993', dx: 0, mat: '1.0000000000000001' }])
            assert.strictEqual(r.nodes[0].x, 9007199254740992)
            assert.strictEqual(r.nodes[0].mat, 1)
        })

    })

    describe('numeric strings are converted before use (K4: the checked value is the used value)', function() {

        it('a string center is added as a number: x "10" with dx 1 gives xmax 10.5 (it used to be the string "100.5")', function() {
            let r = convertColumn([{ x: '10', y: 20, z: 30, dx: 1, dy: 2, dz: 2, mat: 1, type: 0 }])
            let xs = r.nodes.map((n) => n.x)
            assert.deepStrictEqual(xs, [9.5, 10.5, 10.5, 9.5, 9.5, 10.5, 10.5, 9.5])
            for (let nd of r.nodes) {
                assert.strictEqual(typeof nd.x, 'number')
            }
        })

        it('each of x, y, z, dx, dy, dz, mat, type given as a numeric string gives the same result as the number', function() {
            let ref = convertColumn([mkEle()])
            for (let k of ['x', 'y', 'z', 'dx', 'dy', 'dz', 'mat', 'type']) {
                let e = mkEle()
                e[k] = ` ${e[k]} `
                assert.deepStrictEqual(convertColumn([e]), ref, k)
            }
            let all = convertColumn([{ x: '10', y: ' 20', z: '3e1 ', dx: '2.0', dy: '+4', dz: '6', mat: '3', type: '5' }])
            assert.deepStrictEqual(all, ref)
        })

    })

    describe('invalid input: throws before returning, with the index and without the value', function() {

        for (let k of ['x', 'y', 'z', 'dx', 'dy', 'dz']) {
            it(`${k}: ${BAD_NUMS.length} invalid values and a missing key`, function() {
                for (let [title, v] of BAD_NUMS) {
                    let e = mkEle()
                    e[k] = v
                    assert.throws(() => convertColumn([mkEle(), e]), isErr(`invalid eles[1].${k}: must be a valid number`), title)
                }
                let e = mkEle()
                delete e[k]
                assert.throws(() => convertColumn([e]), isErr(`invalid eles[0].${k}: must be a valid number`))
                e[k] = undefined
                assert.throws(() => convertColumn([e]), isErr(`invalid eles[0].${k}: must be a valid number`))
            })
        }

        for (let k of ['mat', 'type']) {
            it(`${k}: ${BAD_NUMS.length} invalid values (a missing ${k} is 0)`, function() {
                for (let [title, v] of BAD_NUMS) {
                    let e = mkEle()
                    e[k] = v
                    assert.throws(() => convertColumn([mkEle(), mkEle(), e]), isErr(`invalid eles[2].${k}: must be a valid number`), title)
                }
            })
        }

        it('eles is not an array, or an element is not an object', function() {
            for (let v of [undefined, null, 5, 'abc', {}, { 0: mkEle() }, true]) {
                assert.throws(() => convertColumn(v), isErr('invalid eles: must be an array'))
            }
            for (let v of [null, undefined, 5, 'abc', [mkEle()], true]) {
                assert.throws(() => convertColumn([mkEle(), v]), isErr('invalid eles[1]: must be an object'))
            }
        })

    })

})
