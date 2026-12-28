use double::Mock;
use std::hint::black_box;
use std::time::Instant;

fn batch(id: usize, n: u64) -> (u128, u64) {
    let m = Mock::<u64, u64>::new(7u64);
    let strings = Mock::<String, u64>::new(7u64);
    let words = ["a".repeat(64), "b".repeat(64)];
    if id == 1 {
        m.use_fn(|x| x + 1);
    }
    if id == 2 {
        m.return_values((0..n).map(|x| x % 17).collect());
    }
    if (5..=7).contains(&id) {
        for i in 0..256 {
            m.call(i);
        }
    }
    let mut sum = 0u64;
    let start = Instant::now();
    match id {
        0..=2 => {
            for i in 0..n {
                sum += m.call(i);
            }
        }
        3 => {
            for i in 0..n {
                sum += strings.call(words[i as usize % 2].clone());
            }
        }
        4 => {
            for i in 0..n {
                sum += m.call(i);
                if i % 32 == 31 {
                    m.reset_calls();
                }
            }
        }
        5..=7 => {
            let base = [0, 254, 256][id - 5];
            for i in 0..n {
                sum += m.called_with(base + i % 2) as u64;
            }
        }
        8 => {
            for i in 0..n {
                let fresh = Mock::<u64, u64>::new(7u64);
                sum += fresh.call(i) + fresh.num_calls() as u64;
            }
        }
        _ => unreachable!(),
    }
    black_box(sum);
    let ns = start.elapsed().as_nanos();
    sum += if id == 3 {
        strings.num_calls()
    } else {
        m.num_calls()
    } as u64;
    (ns, sum)
}

fn main() {
    for id in 0..9 {
        // double prints a diagnostic on each miss. Exclude this I/O-heavy case.
        if id == 7 {
            continue;
        }
        let n = match id {
            8 => 1024,
            5..=7 => 8192,
            _ => 32768,
        };
        for j in 0..17 {
            let (ns, sum) = batch(id, n);
            if j >= 6 {
                eprintln!("{id} {n} {ns} {sum}");
            }
        }
    }
}
