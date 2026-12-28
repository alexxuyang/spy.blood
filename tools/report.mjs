import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read = prefix => [1,2].map(i => JSON.parse(readFileSync(new URL('../benchmarks/'+prefix+i+'.json',import.meta.url))))
const [a,b] = read('optimized')
const [before1,before2] = read('run')
function median(x,y,k) {
  assert.equal(x.name,y.name)
  if (!x[k] && !y[k]) return null
  const samples = [x,y].flatMap(row => {
    assert.equal(row[k].length,33)
    return row[k].map(s => {
      assert.equal(s.n,x.blood[0].n)
      assert.equal(s.sum,x.blood[0].sum)
      return s.ns/s.n
    })
  }).sort((a,b)=>a-b)
  return (samples[32]+samples[33])/2
}
for(const key of ['cpu','node','blood','rust','npm','crate']) assert.equal(a[key],b[key])
const labels=['固定返回值','函数回调 x + 1','一次性队列（32,768 项）','64 字节字符串参数','每 32 次调用清空一次','查询开头命中','查询末尾命中','查询未命中','创建 + 调用 + 计数','Spy 仅记录参数']
console.log('| 场景 | 优化前 | 优化后 | npm | Rust | 优化倍数 | npm / Blood | Rust / Blood |')
console.log('|---|---:|---:|---:|---:|---:|---:|---:|')
for (const [i,x] of a.cases.entries()) {
  const y=b.cases[i]
  assert.equal(x.name,y.name)
  assert.equal(x.name,before1.cases[i].name)
  const old = median(before1.cases[i],before2.cases[i],'blood')
  const med = ['blood','npm','rust'].map(k=>median(x,y,k))
  const columns=[old,...med,old/med[0],...med.slice(1).map(n=>n && n/med[0])]
  console.log('| '+labels[i]+' | '+columns.map(n=>n===null?'—':n.toFixed(2)).join(' | ')+' |')
}
