# spy.blood

[![CI](https://github.com/alexxuyang/spy.blood/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alexxuyang/spy.blood/actions/workflows/ci.yml)

[English](README.md) · [v0.1.0](https://github.com/alexxuyang/spy.blood/releases/tag/v0.1.0) · [MIT](LICENSE)

在 Blood 测试中记录调用次数、参数和顺序。每个实例独立保存记录，无第三方依赖，无需系统能力。已在 Blood 0.0.28 上验证。

只需验证传给依赖的参数时用 `Spy<T>`。需要预设响应、模拟重试或核对每次调用结果时用 `Mock<A, R>`。

跨平台 CI 和每周性能测试使用 Blood 0.0.28。手动运行 Benchmark 时，勾选 `compare_025` 可在同一台 Linux x64 机器上对照 0.0.25。

## 快速开始

在 Blood 应用根目录执行。

```sh
blood pkg add github:alexxuyang/spy.blood@v0.1.0 --name spy
```

将示例保存为 `src/retry_tests.blood`，运行 `blood test`。第一个测试检查重试时收件人是否相同，第二个检查回调的入参和返回值。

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

## `Spy<T>` · 接口

使用 `spy.new<T>()` 创建记录器。多个参数可以组合成结构体，多个操作可以用同一枚举表示，以便核对跨操作的调用顺序。需要在测试替身中显式记录，不会自动拦截已有函数。

| 方法 | 行为 |
|---|---|
| `record(args)` | 接收参数所有权并记录一次。要保留失败的尝试，在可能失败的操作前调用。 |
| `call(args, f)` | 执行不抛出错误的回调，正常返回后记录入参并传回结果。 |
| `called()`、`call_count()` | 检查是否调用过，或读取总次数。 |
| `at(i)`、`last()` | 从零开始按索引读取，或读取最后一次。返回 `Option<view T>`，越界或无记录时返回 `.None`。 |
| `called_with(x)`、`count_with(x)` | 检查参数是否出现过，或统计出现次数。要求 `std.Eq`。 |
| `called_exactly(xs)` | 逐项核对完整序列，包括顺序和重复次数。要求 `std.Eq`。 |
| `reset()` | 清空记录以便复用。 |

修改记录器前需结束对记录的借用。历史记录会随调用次数增长，建议每个测试单独创建实例，在各阶段之间按需清空。

## 带返回值的 Mock

只需要参数时使用 `Spy<T>`。`calls()` 借用完整记录，`clear()` 等价于 `reset()`，`try_call(args, f)` 在执行前记录参数，并向上传递 Blood 原生错误。需要预设行为和逐次结果时使用 `Mock<A, R>`。两者均由测试自行持有。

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
| `mockThrow`, `mockThrowOnce` | `m.set(.Return(.Err(e)))`, `m.once(.Return(.Err(e)))`（使用 `Result<T, E>`） |
| `getMockImplementation` | `m.implementation()`, `m.pending()` |
| `withImplementation` | `m.with_implementation(.Return(v)) { mut inner => inner.call(x) }` |
| `mock.invocationCallOrder` | `let clock = spy.timeline()`, `m.call_in(mut clock, x)`, `m.order_at(i)` |
| `mockClear`, `mockReset`, `mockRestore` | `m.clear()`, `m.reset()`, `m.restore()` |

- `call(x)` 优先按先进先出顺序消耗一次性行为，队列耗尽后使用当前默认行为。更改默认值保留队列，查看下一项不会消耗它。临时作用域有自己的队列，退出时恢复外层行为，返回错误值也会恢复。作用域回调请用 `Result` 表达失败。
- 保存的实现类型为 `fn(move A) -> R`，不能捕获局部变量。参数与结果需支持克隆。固定返回值时直接把参数移入历史，执行函数时给它一份独立副本。无参数用 `()`，可空返回值用 `Option<T>`。
- 可直接使用 `called()`、`call_count()` 和 `called_with(x)`。参数和结果下标从 0 开始。跨实例顺序从 1 开始，仅同一条共享时间线内可比。普通调用不分配顺序号。
- `clear()` 仅清空历史。`reset()` 还会清空待执行队列，恢复初始行为及默认名称 `spy.mock()`。独立 Mock 的 `restore()` 等价于重置。没有全局 Mock 注册表。
- 错误以类型化结果记录。此库不拦截 JavaScript 属性、构造器或接收者，不修改原型，也不模拟执行中状态、异常展开和 Promise 的异步结算。显式传入测试替身即可用 `Result` 表示最终结果。

## 性能对比

本机两轮测试中，Blood 在与 npm 可比的 9 项、与 Rust 可比的 8 项中，中位耗时均最低。单位为**纳秒/次**，越低越好。

Apple M1 Max · macOS arm64 · Blood 0.0.25 Release · Node.js 24.19.0 · rustc 1.82.0 release

| 场景 | Blood | [@vitest/spy 5.1.2](https://www.npmjs.com/package/@vitest/spy/v/5.1.2) | [double 0.2.4](https://docs.rs/double/0.2.4/double/struct.Mock.html) |
|---|---:|---:|---:|
| 固定返回值 | **2.58** | 157.53 | 7.09 |
| 函数回调 x + 1 | **2.71** | 163.39 | 4.50 |
| 一次性队列（32,768 项） | **3.42** | 2760.93 | 5.97 |
| 64 字节字符串参数 | **3.17** | 165.73 | 46.83 |
| 每 32 次调用清空一次 | **2.26** | 129.02 | 6.77 |
| 查询开头命中 | **1.65** | 17.89 | 300.24 |
| 查询末尾命中 | **22.40** | 363.87 | 291.19 |
| 查询未命中 | **22.19** | 365.51 | — |
| 创建 + 调用 + 计数 | **50.94** | 5062.66 | 208.33 |
| Spy 仅记录参数 | **0.37** | — | — |

- 每项取 66 个批次平均耗时的中位数。独立运行两轮，每轮轮换执行顺序，每种实现启动三个独立进程。每个进程预热 6 批，计时 11 批。Node 每批计时前主动执行垃圾回收。
- 前九行测 Mock。Blood 和 Vitest 保留参数和结果，Vitest 还记录额外信息，Rust double 保存入参。各语言的字符串所有权和复制成本也不同。末行单独测轻量 `Spy` 的整数批量追加。
- 队列压力测试预装 32,768 项，只计消费耗时，不能外推到日常短队列。参数查询在 256 条记录中使用 `called_with` 或 JavaScript 的 `mock.calls.some`。Rust double 每次未命中都会输出诊断，故排除该项。
- 普通调用跳过顺序记录。混用 `call` 与 `call_in` 时，下一次有序调用会补齐跳过的位置，表中未计入这项开销。

[测试方法与优化前后对照](benchmarks/README.md) · [第一轮](benchmarks/optimized1.json) · [第二轮](benchmarks/optimized2.json) · [基准脚本](tools/bench.mjs)

## 本地开发

将 `app` 与 `spy.blood` 并排放置，在父目录的 `workspace.blood` 中写入以下内容。

```blood
Workspace { members: ["app", "spy.blood"] }
```

在应用的 `deps` 中添加 `Dep { name: "spy" }`。

## 验证

```sh
blood check
blood lint
blood test
blood test --release
```

可选的对照测试直接运行 npm 原库，用 24 组确定性操作（477 项检查）生成 Blood 断言，核对同步调用、返回值和错误。默认名称按各自语言约定处理。

```sh
tmp=$(mktemp -d)
npm install --prefix "$tmp" --ignore-scripts --no-audit --no-fund @vitest/spy@5.1.2
node tools/compare.mjs "$tmp/node_modules/@vitest/spy"
node tools/compare.mjs "$tmp/node_modules/@vitest/spy" --release
```

复测三方性能时，请先安装 Cargo 和 Rust，沿用上面的 npm 临时目录。原始 JSON 会保存在临时目录中。

```sh
for i in 1 2; do
  node tools/bench.mjs "$tmp/node_modules/@vitest/spy" > "$tmp/run$i.json"
done
```
