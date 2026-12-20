"""Safe AST-based mathematical expression evaluator for parametric CAD dimensions."""

from __future__ import annotations

import ast
import math
import operator
from typing import Mapping

_BINARY_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}

_SAFE_FUNCS = {
    "abs": abs,
    "min": min,
    "max": max,
    "round": round,
    "sqrt": math.sqrt,
    "sin": lambda x: math.sin(math.radians(x)),
    "cos": lambda x: math.cos(math.radians(x)),
    "tan": lambda x: math.tan(math.radians(x)),
    "asin": lambda x: math.degrees(math.asin(x)),
    "acos": lambda x: math.degrees(math.acos(x)),
    "atan": lambda x: math.degrees(math.atan(x)),
    "rad": math.radians,
    "deg": math.degrees,
}

_CONSTANTS = {
    "pi": math.pi,
    "PI": math.pi,
    "e": math.e,
}


def evaluate_expression(expr: str, variables: Mapping[str, float] | None = None) -> float:
    """Safely evaluate a parametric formula such as 'base_w / 2 + wall * 2'."""
    text = expr.strip()
    if not text:
        raise ValueError("Empty expression")

    # Strip trailing unit suffixes like "80 mm" or "2 in"
    unit_scale = 1.0
    lower = text.lower()
    if lower.endswith(" mm"):
        text = text[:-3].strip()
    elif lower.endswith(" in"):
        text = text[:-3].strip()
        unit_scale = 25.4
    elif lower.endswith("°") or lower.endswith(" deg"):
        text = text.rstrip("°").removesuffix(" deg").removesuffix(" DEG").strip()

    env: dict[str, float] = dict(_CONSTANTS)
    if variables:
        for k, v in variables.items():
            env[k] = float(v)

    tree = ast.parse(text, mode="eval")

    def _eval(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.Name):
            if node.id in env:
                return env[node.id]
            raise ValueError(f"Unknown parameter '{node.id}'")
        if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
            return float(_UNARY_OPS[type(node.op)](_eval(node.operand)))
        if isinstance(node, ast.BinOp) and type(node.op) in _BINARY_OPS:
            left = _eval(node.left)
            right = _eval(node.right)
            if isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)) and abs(right) < 1e-12:
                raise ValueError("Division by zero")
            return float(_BINARY_OPS[type(node.op)](left, right))
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            fn = _SAFE_FUNCS.get(node.func.id)
            if fn is None:
                raise ValueError(f"Unsupported function '{node.func.id}'")
            args = [_eval(a) for a in node.args]
            return float(fn(*args))
        raise ValueError(f"Unsupported expression syntax: {ast.dump(node)}")

    result = _eval(tree) * unit_scale
    if not math.isfinite(result):
        raise ValueError("Expression evaluated to non-finite number")
    return result
