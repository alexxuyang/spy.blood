# spy.blood

[![CI](https://github.com/alexxuyang/spy.blood/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alexxuyang/spy.blood/actions/workflows/ci.yml)

[简体中文](README.zh-CN.md) · [v0.1.0](https://github.com/alexxuyang/spy.blood/releases/tag/v0.1.0) · [MIT](LICENSE)

Record typed calls in Blood tests. Each spy owns its history and needs no host capabilities or dependencies. Tested with Blood 0.0.28.

Choose `Spy<T>` to check which arguments reached a dependency. Choose `Mock<A, R>` to script its responses and inspect each result.

Cross-platform CI and weekly benchmarks use Blood 0.0.28. Select `compare_025` when running Benchmark manually to compare with 0.0.25 on the same Linux x64 runner.

## Quick start

Run this in the root of your Blood application.

```sh
blood pkg add github:alexxuyang/spy.blood@v0.1.0 --name spy
```

Save these tests in `src/retry_tests.blood` and run `blood test`. The first checks the recipient on retry. The second forwards a call and checks both its input and output.

```blood
namespace app

fn send(mut attempts: spy.Spy<str>, move recipient: str) -> bool {
    attempts.record(recipient)
    attempts.call_count() > 1
}

test "retry once with the same recipient" {
    let attempts = spy.new<str>()
    if !send(mut attempts, "user@example.org") {
        assert send(mut attempts, "user@example.org")
    }
    assert attempts.called_exactly(["user@example.org", "user@example.org"])
}

test "forward a call" {
    let inputs = spy.new<u64>()
    let answer = inputs.call(21) { n => n * 2 }
    assert answer == 42
    assert inputs.called_with(21)
}
```

## `Spy<T>` · API

Use a struct for multiple arguments or an enum for different operations in a shared timeline. Instrument your test double explicitly. Existing functions are never patched.

| Method | Behavior |
|---|---|
| `record(args)` | Move one argument into the history. Record before a fallible operation to capture failed attempts. |
| `call(args, f)` | Run a non-failing callback, record the input on return and pass the result through. |
| `called()`, `call_count()` | Check for any calls or get the total. |
| `at(i)`, `last()` | Borrow an entry as `Option<view T>`. Indexing starts at zero. Missing entries return `.None`. |
| `called_with(x)`, `count_with(x)` | Check for an equal input or count occurrences. Requires `std.Eq`. |
| `called_exactly(xs)` | Compare all arguments in order, including duplicates. Requires `std.Eq`. |
| `reset()` | Clear the history for reuse. |

Release borrowed views before mutating the spy. History grows with each call. Keep spies local to each test and reset between phases.

## Typed mocks

Use `Spy<T>` for arguments only. `calls()` borrows the full history, `clear()` aliases `reset()`, and `try_call(args, f)` records before forwarding a native Blood failure. Use `Mock<A, R>` for scripted behavior and a result per call. Both types are local to your test.

```blood
namespace app

test "retry after an offline error" {
    let send = spy.mock<str, Result<u64, str>>(.Return(.Ok(200)))
    send.once(.Return(.Err("offline")))
    assert send.call("hello") is .Err("offline")
    assert send.call("hello") is .Ok(200)
    assert send.history().called_exactly(["hello", "hello"])
    assert send.result_at(0) is .Some(.Err("offline"))
}
```

| [@vitest/spy 5.1.2](https://vitest.dev/api/mock) | Blood |
|---|---|
| `fn` | `spy.mock<A, R>(.Return(value))` / `spy.mock<A, R>(.Run(f))` |
| `mock.calls`, `mock.lastCall` | `m.history().calls()`, `m.history().last()` |
| `mock.results` | `m.results()`, `m.result_at(i)`, `m.last_result()`, `m.returned_with(value)` |
| `mockName`, `getMockName` | `m.set_name(label)`, `m.name()` |
| `mockReturnValue`, `mockReturnValueOnce` | `m.set(.Return(v))`, `m.once(.Return(v))` |
| `mockImplementation`, `mockImplementationOnce` | `m.set(.Run(f))`, `m.once(.Run(f))` |
| `mockThrow`, `mockThrowOnce` | `m.set(.Return(.Err(e)))`, `m.once(.Return(.Err(e)))` for `Result<T, E>` |
| `getMockImplementation` | `m.implementation()`, `m.pending()` |
| `withImplementation` | `m.with_implementation(.Return(v)) { mut inner => inner.call(x) }` |
| `mock.invocationCallOrder` | `let clock = spy.timeline()`, `m.call_in(mut clock, x)`, `m.order_at(i)` |
| `mockClear`, `mockReset`, `mockRestore` | `m.clear()`, `m.reset()`, `m.restore()` |

- `call(x)` consumes one queued action in FIFO order, then falls back to the active default on later calls. Changing the default keeps the queue. Peeking does not consume an action. Temporary scopes use a fresh queue and restore the previous behavior even when the body returns an error value. Use `Result` in a scope instead of native `fails`.
- A stored function has type `fn(move A) -> R` and cannot capture local variables. Arguments and results must be cloneable. Fixed responses move the input straight into history. Functions receive an owned copy. Use `()` for no arguments and `Option<T>` for an absent response.
- `called()`, `call_count()` and `called_with(x)` inspect inputs directly. Both histories are zero-based. Order numbers start at one and are comparable only within one shared timeline. Plain calls have no order number.
- Clear removes history only. Reset also drops pending actions and restores the initial action and the name `spy.mock()`. Restore has the same effect on a standalone mock. No global registry is maintained.
- A typed error is a recorded value. JavaScript property interception, constructors, receivers, prototype restoration, in-flight exceptions and Promise settlement have no direct equivalent here. Pass explicit dependencies and model the final outcome with `Result`.

## Performance

In two runs on this machine, Blood had the lowest median time in all nine comparisons with npm and all eight comparable Rust cases. Results are **nanoseconds per operation**, lower is better.

Apple M1 Max · macOS arm64 · Blood 0.0.25 Release · Node.js 24.19.0 · rustc 1.82.0 release

| Workload | Blood | [@vitest/spy 5.1.2](https://www.npmjs.com/package/@vitest/spy/v/5.1.2) | [double 0.2.4](https://docs.rs/double/0.2.4/double/struct.Mock.html) |
|---|---:|---:|---:|
| Fixed return | **2.58** | 157.53 | 7.09 |
| Callback (x + 1) | **2.71** | 163.39 | 4.50 |
| Drain 32,768 queued returns | **3.42** | 2760.93 | 5.97 |
| 64-byte string argument | **3.17** | 165.73 | 46.83 |
| Clear every 32 calls | **2.26** | 129.02 | 6.77 |
| Lookup near start | **1.65** | 17.89 | 300.24 |
| Lookup near end | **22.40** | 363.87 | 291.19 |
| Lookup miss | **22.19** | 365.51 | — |
| Create, call and count | **50.94** | 5062.66 | 208.33 |
| Spy recording only | **0.37** | — | — |

- Each cell is the median of 66 batch averages. Each run rotated the order of three independent processes per implementation. Each process warmed up for six batches and timed eleven. Node ran GC before each batch.
- The first nine rows measure mocks. Blood and Vitest keep inputs and results. Vitest tracks additional metadata and Rust double keeps inputs. String ownership and cloning costs differ. The final row measures batched integer recording with `Spy` alone.
- The queue stress test excludes setup. It drains 32,768 preloaded values and does not predict short retry sequences. Queries search 256 recorded calls via `called_with` or JavaScript `mock.calls.some`. Rust double logs every miss, so this comparison excludes that case.
- Plain calls skip order tracking. When mixing `call` and `call_in`, the next tracked call fills any skipped positions. These timings exclude that cost.

[Method and baseline (Chinese)](benchmarks/README.md) · [Run 1](benchmarks/optimized1.json) · [Run 2](benchmarks/optimized2.json) · [Benchmark driver](tools/bench.mjs)

## Local development

Place `app` and `spy.blood` in a common directory with this `workspace.blood`.

```blood
Workspace { members: ["app", "spy.blood"] }
```

Add `Dep { name: "spy" }` to the application's `deps`.

## Verify

```sh
blood check
blood lint
blood test
blood test --release
```

Optional differential tests run the npm package to generate Blood assertions from 24 deterministic traces (477 checks) of synchronous calls, returns and errors.

```sh
tmp=$(mktemp -d)
npm install --prefix "$tmp" --ignore-scripts --no-audit --no-fund @vitest/spy@5.1.2
node tools/compare.mjs "$tmp/node_modules/@vitest/spy"
node tools/compare.mjs "$tmp/node_modules/@vitest/spy" --release
```

To repeat the three-way benchmark, reuse the npm directory above and run the following with Cargo and Rust installed. The JSON output stays in the temporary directory.

```sh
for i in 1 2; do
  node tools/bench.mjs "$tmp/node_modules/@vitest/spy" > "$tmp/run$i.json"
done
```
