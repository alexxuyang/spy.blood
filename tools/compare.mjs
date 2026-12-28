// Pass the installed @vitest/spy directory. Never install or change project dependencies here.
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const pkg = resolve(process.argv[2] ?? 'node_modules/@vitest/spy')
const { name, version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))
if (name !== '@vitest/spy' || version !== '5.1.2') throw Error('Expected @vitest/spy@5.1.2')
const { fn } = await import(pathToFileURL(join(pkg, 'dist/index.js')))
const root = fileURLToPath(new URL('../', import.meta.url))
const parent = mkdtempSync(join(tmpdir(), 'spy-parity-'))
const tmp = join(parent, 'workspace')
const source = ['namespace app', 'fn inc(move x: u64) -> Result<u64, str> { .Ok(x + 1) }']
let checks = 0
const emit = line => source.push('    ' + line)
const check = condition => { emit('assert ' + condition); checks++ }
const pattern = ({ type, value }) => type === 'throw' ? '.Err("offline")' : '.Ok(' + value + ')'
let seed = 815
const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0)

// Derive expectations from the real npm package, including post-reset behavior.
for (let scenario = 0; scenario < 24; scenario++) {
  const m = fn(x => x + 1)
  source.push('test "npm trace ' + scenario + '" {')
  emit('let m = spy.mock<u64, Result<u64, str>>(.Run(inc))')
  const call = x => {
    try { m(x) } catch (e) { if (e !== 'offline') throw e }
    check('m.call(' + x + ') is ' + pattern(m.mock.results.at(-1)))
    check('m.call_count() == ' + m.mock.calls.length)
  }
  const actions = [
    () => { m.mockThrowOnce('offline'); emit('m.once(.Return(.Err("offline")))') },
    () => { m.mockReturnValueOnce(5); emit('m.once(.Return(.Ok(5)))') },
    () => { m.mockImplementationOnce(x => x + 1); emit('m.once(.Run(inc))') },
    () => { m.mockReturnValue(10); emit('m.set(.Return(.Ok(10)))') },
    () => { m.mockThrow('offline'); emit('m.set(.Return(.Err("offline")))') },
    () => { m.mockImplementation(x => x + 1); emit('m.set(.Run(inc))') },
    () => { m.mockClear(); emit('m.clear()') },
    () => { m.mockReset(); emit('m.reset()') },
    () => { m.mockRestore(); emit('m.restore()') },
    () => {
      let expected
      m.withImplementation(() => 75, () => { expected = m(42) })
      check('m.with_implementation(.Return(.Ok(75))) { mut t => t.call(42) } is .Ok(' + expected + ')')
    },
    () => call(6), () => call(0), () => call(15),
  ]
  for (let i = 0; i < 12; i++) actions[random() % actions.length]()
  for (const x of [1, 2, 3, 4]) call(x)
  check('m.history().called_exactly([' + m.mock.calls.flat().join(', ') + '])')
  check('m.results().len == ' + m.mock.results.length)
  m.mock.results.forEach((r, i) => check('m.result_at(' + i + ') is .Some(' + pattern(r) + ')'))
  source.push('}')
}
try {
  for (const dir of ['app', 'spy']) mkdirSync(join(tmp, dir, 'src'), { recursive: true })
  for (const file of ['package.blood', 'src/spy.blood', 'src/mock.blood'])
    copyFileSync(join(root, file), join(tmp, 'spy', file))
  writeFileSync(join(tmp, 'workspace.blood'), 'Workspace { members: ["app", "spy"] }\n')
  writeFileSync(join(tmp, 'app/package.blood'), 'Package { name: "app", src: "src", deps: [Dep { name: "spy" }], caps: [] }\n')
  writeFileSync(join(tmp, 'app/src/parity_tests.blood'), source.join('\n') + '\n')
  execFileSync('blood', ['test', ...process.argv.slice(3)], {
    cwd: tmp, stdio: 'inherit', env: { ...process.env, BLOOD_DB: join(parent, 'store') },
  })
  console.log(checks + ' checks passed against ' + name + '@' + version)
} finally {
  rmSync(parent, { recursive: true, force: true })
}
