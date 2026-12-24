use serde_json::{Number, Value};

/// Lê JSON e normaliza números: valor inteiro vira inteiro (`1.0`, `1e0`, `-0`).
/// O `serde_json` já recusa UTF-8 inválido, surrogate isolado e mais de 128 níveis.
pub fn parse_json(bytes: &[u8]) -> Option<Value> {
    let mut value = serde_json::from_slice(bytes).ok()?;
    normalize(&mut value);
    Some(value)
}

fn normalize(value: &mut Value) {
    match value {
        Value::Number(number) => {
            if let Some(x) = number.as_f64()
                && number.is_f64()
                && x.fract() == 0.0
                && x.abs() < 9.0e18
            {
                *number = Number::from(x as i64);
            }
        }
        Value::Array(items) => items.iter_mut().for_each(normalize),
        Value::Object(map) => map.values_mut().for_each(normalize),
        _ => {}
    }
}

/// JSON com chaves ordenadas (UTF-16, como o `sort` do JS) e sem espaços.
pub fn canonical(value: &Value) -> String {
    let mut out = String::new();
    write_canonical(value, &mut out);
    out
}

fn write_canonical(value: &Value, out: &mut String) {
    match value {
        Value::Array(items) => {
            out.push('[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                write_canonical(item, out);
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            entries.sort_by(|a, b| a.0.encode_utf16().cmp(b.0.encode_utf16()));
            out.push('{');
            for (index, (key, item)) in entries.into_iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                out.push_str(&Value::from(key.as_str()).to_string());
                out.push(':');
                write_canonical(item, out);
            }
            out.push('}');
        }
        // Escapa como o `JSON.stringify`.
        scalar => out.push_str(&scalar.to_string()),
    }
}
