"""Collect outputs from a trusted Python module. Stdout is reserved for JSON."""
import contextlib
import copy
import json
import runpy
import sys
from pathlib import Path


def check(value, depth=0):
    if depth > 32:
        raise ValueError("JSON nesting exceeds 32 levels")
    if type(value) is list:
        for item in value:
            check(item, depth + 1)
    elif type(value) is dict and all(type(key) is str for key in value):
        for item in value.values():
            check(item, depth + 1)
    elif type(value) in (int, float) and abs(value) <= 9007199254740991:
        pass
    elif value is not None and type(value) not in (str, bool):
        raise ValueError("Expected a JSON-compatible result")


def collect(path):
    sys.path.insert(0, str(Path(path).resolve().parent))
    module = runpy.run_path(path)
    inputs, candidates = module["inputs"], module["candidates"]
    if not (1 <= len(inputs) <= 120 and 2 <= len(candidates) <= 12):
        raise ValueError("Supply 1–120 inputs and 2–12 candidates")
    rows = []
    for num, args in enumerate(inputs, 1):
        check(args)
        if not isinstance(args, list):
            raise ValueError("Each input must be a list of arguments")
        outputs = []
        for name, fn in candidates.items():
            try:
                result = fn(*copy.deepcopy(args))
                check(result)
                outputs.append(copy.deepcopy(result))
            except Exception as exc:
                raise ValueError(f"{name}, row {num}: {exc}") from exc
        rows.append({"args": args, "outputs": outputs})
    return {"name": module["name"], "names": list(candidates), "rows": rows}


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        data = collect(sys.argv[1])
    print(json.dumps(data, allow_nan=False))
