//! Derivações puras da projeção, portadas de `packages/view-model/src`.
//! O núcleo não lê relógio: o instante sempre entra como argumento ou vem de `run.updatedAt`.

pub mod alerts;
pub mod graph;
pub mod timeline;
pub mod visual;

use crate::RunView;

/// `AAAA-MM-DDTHH:MM:SS.mmmZ` em milissegundos desde 1970, como o `Date.parse` do V8:
/// dia até 31 em qualquer mês (o excesso rola para o mês seguinte) e `24:00:00.000`.
pub fn parse_ms(at: &str) -> Option<i64> {
    let b = at.as_bytes();
    let shape = b.len() == 24
        && b.iter().enumerate().all(|(i, &c)| match i {
            4 | 7 => c == b'-',
            10 => c == b'T',
            13 | 16 => c == b':',
            19 => c == b'.',
            23 => c == b'Z',
            _ => c.is_ascii_digit(),
        });
    if !shape {
        return None;
    }
    let num = |from: usize, to: usize| {
        b[from..to]
            .iter()
            .fold(0i64, |n, &c| n * 10 + i64::from(c - b'0'))
    };
    let (year, month, day) = (num(0, 4), num(5, 7), num(8, 10));
    let (hour, minute, second, milli) = (num(11, 13), num(14, 16), num(17, 19), num(20, 23));
    let hour_ok = hour < 24 || (hour == 24 && minute == 0 && second == 0 && milli == 0);
    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || !hour_ok
        || minute > 59
        || second > 59
    {
        return None;
    }
    let time = hour * 3_600_000 + minute * 60_000 + second * 1000 + milli;
    Some(days_from_civil(year, month, day) * 86_400_000 + time)
}

/// Dias desde 1970-01-01 no calendário gregoriano proléptico (algoritmo de H. Hinnant).
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year - era * 400;
    let doy = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Instante de `run.updatedAt`, o "agora" quando nenhum é informado.
pub fn updated_ms(run: &RunView) -> i64 {
    // Diário validado sempre interpreta; o JS cairia no relógio, que o núcleo não lê.
    parse_ms(&run.updated_at).unwrap_or(0)
}
