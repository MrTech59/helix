use serde_json::Value;

/// Extract a JSON value from model output that may be raw JSON or wrapped in ```json fences.
pub fn extract_json_value(raw: &str) -> Result<Value, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Output is empty; expected JSON".to_string());
    }
    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
        return Ok(val);
    }

    // Try fenced code blocks: ```json ... ``` or ``` ... ```
    let mut search = trimmed;
    while let Some(start) = search.find("```") {
        let after_ticks = &search[start + 3..];
        let body_start = after_ticks.find('\n').map(|i| i + 1).unwrap_or(0);
        let rest = &after_ticks[body_start..];
        if let Some(end) = rest.find("```") {
            let candidate = rest[..end].trim();
            if let Ok(val) = serde_json::from_str::<Value>(candidate) {
                return Ok(val);
            }
            search = &rest[end + 3..];
        } else {
            break;
        }
    }

    // Fallback: slice between first `{`/`[` and matching last `}`/`]`.
    if let (Some(s), Some(e)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if s < e {
            if let Ok(val) = serde_json::from_str::<Value>(&trimmed[s..=e]) {
                return Ok(val);
            }
        }
    }
    if let (Some(s), Some(e)) = (trimmed.find('['), trimmed.rfind(']')) {
        if s < e {
            if let Ok(val) = serde_json::from_str::<Value>(&trimmed[s..=e]) {
                return Ok(val);
            }
        }
    }

    Err("Could not parse valid JSON from agent output".to_string())
}

/// Validate a JSON value against a JSON Schema (subset of Draft 7 / 2020-12).
/// Returns `Ok(())` on success or `Err(Vec<String>)` listing human-readable validation errors.
pub fn validate_against_schema(value: &Value, schema: &Value) -> Result<(), Vec<String>> {
    let mut errors = Vec::new();
    validate_node(value, schema, "$", &mut errors);
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

fn validate_node(value: &Value, schema: &Value, path: &str, errors: &mut Vec<String>) {
    if let Some(b) = schema.as_bool() {
        if !b {
            errors.push(format!("{path}: value disallowed by false schema"));
        }
        return;
    }

    let Some(obj) = schema.as_object() else {
        return;
    };

    if let Some(expected_const) = obj.get("const") {
        if value != expected_const {
            errors.push(format!("{path}: expected constant value {expected_const}"));
        }
    }

    if let Some(Value::Array(enum_vals)) = obj.get("enum") {
        if !enum_vals.iter().any(|v| v == value) {
            errors.push(format!("{path}: value is not one of the allowed enum values"));
        }
    }

    if let Some(type_val) = obj.get("type") {
        let allowed_types: Vec<&str> = match type_val {
            Value::String(s) => vec![s.as_str()],
            Value::Array(arr) => arr.iter().filter_map(|v| v.as_str()).collect(),
            _ => Vec::new(),
        };
        if !allowed_types.is_empty() && !allowed_types.iter().any(|t| matches_type(value, t)) {
            errors.push(format!(
                "{path}: expected type {}, got {}",
                allowed_types.join(" | "),
                json_type_name(value)
            ));
            return;
        }
    }

    if let Some(Value::Array(all_of)) = obj.get("allOf") {
        for sub in all_of {
            validate_node(value, sub, path, errors);
        }
    }

    if let Some(Value::Array(any_of)) = obj.get("anyOf") {
        let matched = any_of.iter().any(|sub| validate_against_schema(value, sub).is_ok());
        if !matched {
            errors.push(format!("{path}: value did not match any schema in anyOf"));
        }
    }

    if let Some(Value::Array(one_of)) = obj.get("oneOf") {
        let count = one_of
            .iter()
            .filter(|sub| validate_against_schema(value, sub).is_ok())
            .count();
        if count != 1 {
            errors.push(format!(
                "{path}: value matched {count} schemas in oneOf (expected exactly 1)"
            ));
        }
    }

    match value {
        Value::String(s) => {
            let char_len = s.chars().count();
            if let Some(min) = obj.get("minLength").and_then(|v| v.as_u64()) {
                if (char_len as u64) < min {
                    errors.push(format!(
                        "{path}: string length {char_len} is less than minLength {min}"
                    ));
                }
            }
            if let Some(max) = obj.get("maxLength").and_then(|v| v.as_u64()) {
                if (char_len as u64) > max {
                    errors.push(format!(
                        "{path}: string length {char_len} exceeds maxLength {max}"
                    ));
                }
            }
        }
        Value::Number(n) => {
            if let Some(f) = n.as_f64() {
                if let Some(min) = obj.get("minimum").and_then(|v| v.as_f64()) {
                    if f < min {
                        errors.push(format!("{path}: number {f} is less than minimum {min}"));
                    }
                }
                if let Some(max) = obj.get("maximum").and_then(|v| v.as_f64()) {
                    if f > max {
                        errors.push(format!("{path}: number {f} exceeds maximum {max}"));
                    }
                }
                if let Some(min) = obj.get("exclusiveMinimum").and_then(|v| v.as_f64()) {
                    if f <= min {
                        errors.push(format!(
                            "{path}: number {f} must be greater than exclusiveMinimum {min}"
                        ));
                    }
                }
                if let Some(max) = obj.get("exclusiveMaximum").and_then(|v| v.as_f64()) {
                    if f >= max {
                        errors.push(format!(
                            "{path}: number {f} must be less than exclusiveMaximum {max}"
                        ));
                    }
                }
            }
        }
        Value::Array(items) => {
            if let Some(min) = obj.get("minItems").and_then(|v| v.as_u64()) {
                if (items.len() as u64) < min {
                    errors.push(format!(
                        "{path}: array length {} is less than minItems {min}",
                        items.len()
                    ));
                }
            }
            if let Some(max) = obj.get("maxItems").and_then(|v| v.as_u64()) {
                if (items.len() as u64) > max {
                    errors.push(format!(
                        "{path}: array length {} exceeds maxItems {max}",
                        items.len()
                    ));
                }
            }
            if let Some(item_schema) = obj.get("items") {
                for (idx, item) in items.iter().enumerate() {
                    validate_node(item, item_schema, &format!("{path}[{idx}]"), errors);
                }
            }
        }
        Value::Object(map) => {
            if let Some(Value::Array(required)) = obj.get("required") {
                for req in required.iter().filter_map(|v| v.as_str()) {
                    if !map.contains_key(req) {
                        errors.push(format!("{path}: missing required property '{req}'"));
                    }
                }
            }

            let props = obj.get("properties").and_then(|v| v.as_object());
            if let Some(props) = props {
                for (k, prop_schema) in props {
                    if let Some(val) = map.get(k) {
                        validate_node(val, prop_schema, &format!("{path}.{k}"), errors);
                    }
                }
            }

            if let Some(addl) = obj.get("additionalProperties") {
                for (k, val) in map {
                    let declared = props.map(|p| p.contains_key(k)).unwrap_or(false);
                    if !declared {
                        match addl {
                            Value::Bool(false) => {
                                errors.push(format!("{path}: unexpected additional property '{k}'"));
                            }
                            Value::Bool(true) => {}
                            schema_val => {
                                validate_node(val, schema_val, &format!("{path}.{k}"), errors);
                            }
                        }
                    }
                }
            }
        }
        _ => {}
    }
}

fn matches_type(value: &Value, expected: &str) -> bool {
    match expected {
        "null" => value.is_null(),
        "boolean" => value.is_boolean(),
        "string" => value.is_string(),
        "array" => value.is_array(),
        "object" => value.is_object(),
        "number" => value.is_number(),
        "integer" => match value {
            Value::Number(n) => {
                n.is_i64()
                    || n.is_u64()
                    || n.as_f64()
                        .map(|f| f.is_finite() && f.fract() == 0.0)
                        .unwrap_or(false)
            }
            _ => false,
        },
        _ => true,
    }
}

fn json_type_name(value: &Value) -> &'static str {
    match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}
