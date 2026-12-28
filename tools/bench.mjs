import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, cpSync, writeFileSync, rmSync, readFileSync, mkdirSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {tmpdir, cpus, release} from 'node:os'
import {pathToFileURL} from 'node:url'

const pkg = resolve(process.argv[2])
const meta = JSON.parse(readFileSync(join(pkg, 'package.json')))
assert.equal(meta.name, '@vitest/spy')
assert.equal(meta.version, '5.1.2')
const {fn} = await import(pathToFileURL(join(pkg, 'dist/index.js')))
const cases = ['constant','callback','queued','string64','clear32','early','late','miss','create','record']
const expected = [262144,536920064,294876,262144,229376,8448,8448,256,8192,65535]
function batch(id, n) {
  const m = fn(() => 7)
  const words = ['a'.repeat(64), 'b'.repeat(64)]
  if (id === 1) m.mockImplementation(x => x + 1)
  if (id === 2) for (let i=0; i<n; i++) m.mockReturnValueOnce(i % 17)
  if (id >= 5 && id <= 7) for (let i=0; i<256; i++) m(i)
  let sum = 0
  const t = process.hrtime.bigint()
  if (id <= 2) {
    for (let i=0; i<n; i++) sum += m(i)
  } else if (id === 3) {
    for (let i=0; i<n; i++) sum += m(words[i%2])
  } else if (id === 4) {
    for (let i=0; i<n; i++) {
      sum += m(i)
      if (i%32 === 31) m.mockClear()
    }
  } else if (id <= 7) {
    const base = [0,254,256][id-5]
    for (let i=0; i<n; i++) {
      const target = base + i%2
      if (m.mock.calls.some(args => args[0] === target)) sum++
    }
  } else {
    for (let i=0; i<n; i++) {
      const fresh = fn(() => 7)
      sum += fresh(i) + fresh.mock.calls.length
    }
  }
  const ns = Number(process.hrtime.bigint()-t)
  return [ns, sum + m.mock.calls.length]
}
if (process.argv[3] === 'worker') {
  for (let id=0; id<9; id++) {
    const n = id === 8 ? 1024 : id >= 5 ? 8192 : 32768
    for (let j=0; j<17; j++) {
      global.gc()
      const [ns, sum] = batch(id, n)
      if (j >= 6) console.error(id,n,ns,sum)
    }
  }
} else {
  const dir = mkdtempSync(join(tmpdir(),'spy-bench-'))
  const cwd = join(dir,'workspace')
  const version = cmd => execFileSync(cmd,['--version'],{encoding:'utf8'}).trim()
  const data = {cpu:cpus()[0]?.model,arch:process.arch,kernel:release(),node:process.version,
    blood:version('blood'),rust:version('rustc'),npm:meta.version,crate:'double 0.2.4',
    cases:cases.map(name => ({name}))}
  try {
    mkdirSync(join(cwd,'probe'),{recursive:true})
    for (const p of ['src','package.blood']) cpSync(new URL('../'+p,import.meta.url),join(cwd,'lib',p),{recursive:true})
    writeFileSync(join(cwd,'workspace.blood'),'Workspace { members: ["lib","probe"] }')
    writeFileSync(join(cwd,'probe/package.blood'),'Package { name: "probe", src: ".", deps: [Dep { name: "spy" }] }')
    cpSync(new URL('./bench.blood.in',import.meta.url),join(cwd,'probe/main.blood'))
    const blood = join(dir,'bench')
    execFileSync('blood',['build','probe.main','--release','-o',blood],{cwd,env:{...process.env,BLOOD_DB:join(dir,'db')}})
    const rust = join(dir,'rust')
    for (const p of ['Cargo.toml','Cargo.lock','src']) cpSync(new URL('./bench-rust/'+p,import.meta.url),join(rust,p),{recursive:true})
    execFileSync('cargo',['build','--release','--locked','--target-dir',join(dir,'target')],{cwd:rust})
    const commands = {blood:[blood],npm:[process.execPath,'--expose-gc',process.argv[1],pkg,'worker'],rust:[join(dir,'target/release/spy-bench')]}
    const names = Object.keys(commands)
    for (let round=0; round<3; round++) for (let i=0; i<3; i++) {
      const name = names[(i+round)%3]
      const [cmd,...args] = commands[name]
      const r = spawnSync(cmd,args,{encoding:'utf8'})
      assert.equal(r.status,0,r.stderr)
      for (const line of r.stderr.trim().split('\n')) {
        const [id,n,ns,sum] = line.split(' ').map(Number)
        assert.equal(sum,expected[id],name+' '+line)
        assert.equal(n,id===8?1024:id>=5&&id<=7?8192:32768)
        assert.ok(ns>0)
        ;(data.cases[id][name] ??= []).push({round,n,ns,sum})
      }
    }
    for (const [id,row] of data.cases.entries()) {
      console.error(row.name,...names.map(name => {
        if (id===9 && name!=='blood' || id===7 && name==='rust') return '-'
        const samples = row[name]
        assert.equal(samples.length,33)
        return samples.map(x=>x.ns/x.n).sort((a,b)=>a-b)[16].toFixed(2)
      }))
    }
    console.log(JSON.stringify(data,null,2))
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
