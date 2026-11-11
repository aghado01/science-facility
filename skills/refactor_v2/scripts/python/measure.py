#!/usr/bin/env python3
"""Read-only Python structure metrics for refactor audits. Parses files; imports nothing from them.

Requires Python 3.11+. Stdlib only.

    python measure.py DIR [--commits 150] [--top 15] [--json]
    python measure.py DIR --write-baseline FILE
    python measure.py DIR --check-baseline FILE

DIR is the scope of the review: src/ or any sub-tree of it. Every .py file below it is measured.

Output is a list of places to read, not a list of findings. Churn is per file, so a quiet
function in a busy file ranks higher than it should; confirm each candidate in the code.
"""
import argparse
import ast
import collections
import json
import pathlib
import re
import subprocess
import sys

DEFS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
BRANCHES = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler, ast.BoolOp, ast.IfExp,
            ast.comprehension, ast.match_case)
BLOCKS = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.Try, ast.TryStar, ast.With, ast.AsyncWith)
NAMEDTUPLE_API = {"_replace", "_asdict", "_fields", "_make", "_field_defaults"}
BROAD = {"Exception", "BaseException"}
TYPING_MODULES = {"typing", "typing_extensions"}
LEGACY_TYPING = {
    "List", "Dict", "Set", "FrozenSet", "Tuple", "Type", "Optional", "Union",
    "Deque", "DefaultDict", "OrderedDict", "Counter", "ChainMap", "Pattern", "Match",
    "ContextManager", "AsyncContextManager", "AbstractSet", "MutableSet", "Callable",
    "Iterable", "Iterator", "Generator", "Reversible", "Collection", "Container", "Hashable", "Sized",
    "Sequence", "MutableSequence", "Mapping", "MutableMapping", "KeysView", "ItemsView", "ValuesView",
    "MappingView", "Awaitable", "Coroutine", "AsyncIterable", "AsyncIterator", "AsyncGenerator"}
SKIP_DIRS = {".venv", "venv", "__pycache__", ".git", "build", "dist"}
DICT_RECORD = re.compile(r"\b[Dd]ict\[\s*str\s*,\s*Any\s*\]")
TYPE_HOLE = re.compile(r"#\s*type:\s*ignore|\bcast\(")


def own_nodes(function):
    """Walk a function body without entering nested definitions, which are measured separately."""
    stack = list(ast.iter_child_nodes(function))
    while stack:
        node = stack.pop()
        if isinstance(node, DEFS):
            continue
        yield node
        stack.extend(ast.iter_child_nodes(node))


def nesting(node, depth=0):
    best = depth
    for child in ast.iter_child_nodes(node):
        if isinstance(child, DEFS):
            continue
        is_elif = isinstance(node, ast.If) and isinstance(child, ast.If) and node.orelse == [child]
        step = isinstance(child, BLOCKS) and not is_elif
        best = max(best, nesting(child, depth + step))
    return best


def is_bool_param(arg, default):
    annotated = isinstance(arg.annotation, ast.Name) and arg.annotation.id == "bool"
    defaulted = isinstance(default, ast.Constant) and isinstance(default.value, bool)
    return annotated or defaulted


def bool_param_count(function):
    args = function.args
    positional = args.posonlyargs + args.args
    defaults = [None] * (len(positional) - len(args.defaults)) + list(args.defaults)
    pairs = list(zip(positional, defaults)) + list(zip(args.kwonlyargs, args.kw_defaults))
    return sum(is_bool_param(arg, default) for arg, default in pairs)


def is_swallowed(handler):
    """A broad handler that re-raises on some path is cleanup, not swallowing."""
    kinds = handler.type.elts if isinstance(handler.type, ast.Tuple) else [handler.type]
    broad = handler.type is None or any(getattr(kind, "id", None) in BROAD for kind in kinds)
    return broad and not any(isinstance(node, ast.Raise) for node in own_nodes(handler))


def module_path(rel):
    parts = tuple(rel.removesuffix(".py").split("/"))
    return parts[:-1] if parts[-1] == "__init__" else parts


class Tree:
    """Maps imports onto the files found under root, so resolving them never needs __init__.py."""

    def __init__(self, root, rels):
        self.root = root.parts
        self.dirs = {parts[:end] for parts in (tuple(rel.split("/")[:-1]) for rel in rels)
                     for end in range(1, len(parts) + 1)}
        self.known = self.dirs | {module_path(rel) for rel in rels}

    def absolute(self, parts):
        """Drop the leading part of an absolute import that names the root's own path."""
        for size in range(min(len(parts), len(self.root)), 0, -1):
            rest = parts[size:]
            if parts[:size] == self.root[-size:] and (not rest or rest[:1] in self.known):
                return rest
        return parts

    def resolve(self, path):
        """The deepest module or package on this path, or () if it is outside the tree."""
        while path and path not in self.known:
            path = path[:-1]
        return path


class Scan(ast.NodeVisitor):
    def __init__(self, rel, tree):
        self.parts = rel.split("/")
        self.module = module_path(rel)
        self.tree = tree
        self.depth = 0
        self.scope = []
        self.functions = []
        self.signals = collections.defaultdict(list)
        self.edges = collections.Counter()
        self.imported = set()
        self.typing_names = set()

    def visit_ClassDef(self, node):
        self.scope.append(node.name)
        self.generic_visit(node)
        self.scope.pop()

    def visit_function(self, node):
        own = list(own_nodes(node))
        positional = node.args.posonlyargs + node.args.args
        self.functions.append({
            "name": ".".join(self.scope + [node.name]), "line": node.lineno,
            "lines": node.end_lineno - node.lineno + 1,
            "branches": 1 + sum(isinstance(sub, BRANCHES) for sub in own), "nesting": nesting(node),
            "params": len(positional + node.args.kwonlyargs)})
        if bool_param_count(node) >= 2:
            self.signals["mode_flags"].append(node.lineno)
        if sum(arg.arg not in ("self", "cls") for arg in positional) > 5:
            self.signals["long_params"].append(node.lineno)
        self.depth += 1
        self.scope.append(node.name)
        self.generic_visit(node)
        self.scope.pop()
        self.depth -= 1

    visit_FunctionDef = visit_function
    visit_AsyncFunctionDef = visit_function

    def visit_Import(self, node):
        if self.depth:
            self.signals["local_imports"].append(node.lineno)
        for alias in node.names:
            if alias.name in TYPING_MODULES:
                self.typing_names.add(alias.asname or alias.name)
            self.add_edge(self.tree.resolve(self.tree.absolute(tuple(alias.name.split(".")))))

    def visit_ImportFrom(self, node):
        if self.depth:
            self.signals["local_imports"].append(node.lineno)
        if any(alias.name.startswith("_") and not alias.name.startswith("__") for alias in node.names):
            self.signals["private_imports"].append(node.lineno)
        if not node.level and node.module in TYPING_MODULES:
            self.signals["legacy_typing"].extend(
                node.lineno for alias in node.names if alias.name in LEGACY_TYPING)
        module = tuple(node.module.split(".")) if node.module else ()
        if node.level:
            package = self.parts[:-1]
            if node.level - 1 > len(package):
                return
            base = tuple(package[:len(package) - (node.level - 1)]) + module
        else:
            base = self.tree.absolute(module)
        for target in {self.tree.resolve(base + (alias.name,)) for alias in node.names}:
            self.add_edge(target)

    def add_edge(self, target):
        """Count an import once, between the two siblings where its paths diverge."""
        self.imported.add(target)
        pairs = zip(self.module, target)
        depth = next((index for index, (a, b) in enumerate(pairs) if a != b), None)
        if depth is not None:
            self.edges[(self.module[:depth], self.module[depth], target[depth])] += 1

    def visit_Call(self, node):
        if isinstance(node.func, ast.Name) and node.func.id in ("getattr", "hasattr") and len(node.args) >= 2:
            name = node.args[1]
            if isinstance(name, ast.Constant) and isinstance(name.value, str):
                self.signals["dynamic_access"].append(node.lineno)
        self.generic_visit(node)

    def visit_Attribute(self, node):
        name = node.attr
        base = node.value
        is_self = isinstance(base, ast.Name) and base.id in ("self", "cls")
        is_super = isinstance(base, ast.Call) and getattr(base.func, "id", None) == "super"
        if name in LEGACY_TYPING and isinstance(base, ast.Name) and base.id in self.typing_names:
            self.signals["legacy_typing"].append(node.lineno)
        if name.startswith("_") and not name.startswith("__") and name not in NAMEDTUPLE_API \
                and not is_self and not is_super:
            self.signals["private_access"].append(node.lineno)
        self.generic_visit(node)

    def visit_ExceptHandler(self, node):
        if is_swallowed(node):
            self.signals["swallowed_excepts"].append(node.lineno)
        self.generic_visit(node)


def churn(root, commits):
    """Commits touching each file, with paths relative to root."""
    command = ["git", "-c", "core.quotepath=off", "-C", str(root), "log", "-n", str(commits),
               "--relative", "--name-only", "--format=", "--", "."]
    result = subprocess.run(command, capture_output=True, encoding="utf-8", errors="replace")
    if result.returncode:
        print(f"warning: no churn data: {result.stderr.strip()}", file=sys.stderr)
        return collections.Counter()
    return collections.Counter(line.strip() for line in result.stdout.splitlines() if line.strip())


def source_files(root):
    for path in sorted(root.rglob("*.py")):
        if not SKIP_DIRS.intersection(path.relative_to(root).parts):
            yield path


def missing_inits(rels, tree, imported):
    """Directories that act as packages without __init__.py: inside a package, or imported as one."""
    inits = {module_path(rel) for rel in rels if rel.split("/")[-1] == "__init__.py"}
    used = {target[:end] for target in imported for end in range(1, len(target) + 1)}
    return sorted("/".join(path) + "/" for path in tree.dirs
                  if path not in inits and (path[:-1] in inits or path in used))


def measure(root, commits):
    paths = list(source_files(root))
    rels = [path.relative_to(root).as_posix() for path in paths]
    tree = Tree(root, rels)
    touched = churn(root, commits)
    functions, files, edges, errors = [], {}, collections.Counter(), []
    imported = set()
    total_lines = 0
    for path, rel in zip(paths, rels):
        text = path.read_text(encoding="utf-8-sig", errors="replace")
        total_lines += text.count("\n") + 1
        try:
            parsed = ast.parse(text)
        except SyntaxError as error:
            errors.append(f"{rel}:{error.lineno}: {error.msg}")
            continue
        scan = Scan(rel, tree)
        scan.visit(parsed)
        imported |= scan.imported
        for number, line in enumerate(text.splitlines(), 1):
            if DICT_RECORD.search(line):
                scan.signals["dict_records"].append(number)
            if TYPE_HOLE.search(line):
                scan.signals["type_holes"].append(number)
        for function in scan.functions:
            function.update(file=rel, commits=touched[rel], score=function["branches"] * touched[rel])
            functions.append(function)
        files[rel] = {"commits": touched[rel], "signals": {k: sorted(v) for k, v in scan.signals.items()}}
        edges.update(scan.edges)
    return {"files": files, "functions": functions, "edges": edges, "errors": errors,
            "missing_init": missing_inits(rels, tree, imported),
            "total_lines": total_lines, "commits_scanned": commits}


def percentile(values, fraction):
    ordered = sorted(values)
    return ordered[min(int(len(ordered) * fraction), len(ordered) - 1)] if ordered else 0


def signal_totals(result):
    totals = collections.Counter()
    for info in result["files"].values():
        for name, lines in info["signals"].items():
            totals[name] += len(lines)
    return totals


def mutual_edges(edges):
    return [{"package": "/".join(package) + "/" if package else "./", "a": a, "b": b,
             "a_to_b": n, "b_to_a": edges[(package, b, a)]}
            for (package, a, b), n in sorted(edges.items()) if a < b and (package, b, a) in edges]


def report_data(result, top):
    functions = result["functions"]
    lines = [f["lines"] for f in functions]
    branches = [f["branches"] for f in functions]
    by_score = sorted(functions, key=lambda f: (-f["score"], -f["branches"]))
    return {
        "summary": {"files": len(result["files"]), "lines": result["total_lines"], "functions": len(functions),
                    "commits_scanned": result["commits_scanned"], "parse_errors": result["errors"]},
        "distribution": {"lines": {p: percentile(lines, q) for p, q in (("p50", .5), ("p90", .9), ("p99", .99))},
                         "branches": {p: percentile(branches, q) for p, q in (("p50", .5), ("p90", .9), ("p99", .99))}},
        "hotspots": by_score[:top],
        "longest": sorted(functions, key=lambda f: -f["lines"])[:top],
        "signals": signal_totals(result),
        "signal_files": {name: sorted(((rel, info["signals"][name]) for rel, info in result["files"].items()
                                       if name in info["signals"]), key=lambda row: -len(row[1]))[:top]
                         for name in signal_totals(result)},
        "mutual_imports": mutual_edges(result["edges"]),
        "missing_init": result["missing_init"]}


def function_row(f):
    return (f"{f['score']:>6} {f['branches']:>4} {f['commits']:>4} {f['lines']:>5} {f['nesting']:>3}  "
            f"{f['file']}:{f['line']} {f['name']}")


def print_text(data):
    s = data["summary"]
    print(f"{s['files']} files, {s['lines']} lines, {s['functions']} functions, last {s['commits_scanned']} commits")
    for error in s["parse_errors"]:
        print(f"parse error: {error}")
    d = data["distribution"]
    print(f"function lines {d['lines']}; branches {d['branches']}")
    print("\n# hotspots (branches x file commits)\n score  brn  com lines nst  location")
    for function in data["hotspots"]:
        print(function_row(function))
    print("\n# longest\n score  brn  com lines nst  location")
    for function in data["longest"]:
        print(function_row(function))
    print("\n# signals")
    for name, total in sorted(data["signals"].items()):
        print(f"\n{name}: {total}")
        for rel, lines in data["signal_files"][name]:
            unique = list(dict.fromkeys(lines))
            shown = ",".join(map(str, unique[:6])) + (",..." if len(unique) > 6 else "")
            print(f"  {len(lines):>4} {rel}: {shown}")
    print("\n# mutual imports within each package (a->b / b->a)")
    for row in data["mutual_imports"]:
        print(f"  {row['package']}: {row['a']} <-> {row['b']}: {row['a_to_b']} / {row['b_to_a']}")
    print("\n# directories used as packages without __init__.py (advisory)")
    for path in data["missing_init"]:
        print(f"  {path}")


def baseline_counts(result, limit):
    counts = {rel: {name: len(lines) for name, lines in info["signals"].items()}
              for rel, info in result["files"].items()}
    for function in result["functions"]:
        excess = function["branches"] - limit
        if excess > 0:
            row = counts[function["file"]]
            row["excess_branches"] = row.get("excess_branches", 0) + excess
    return counts


def write_baseline(result, path):
    limit = percentile([f["branches"] for f in result["functions"]], .95)
    payload = {"branch_limit": limit, "files": baseline_counts(result, limit)}
    pathlib.Path(path).write_text(json.dumps(payload, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    print(f"baseline written to {path}; branch limit {limit}")


def check_baseline(result, path):
    """Moving code between files reads as growth; rewrite the baseline after an intended move."""
    baseline = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    current = baseline_counts(result, baseline["branch_limit"])
    grown = [f"{rel}: {name} {baseline['files'].get(rel, {}).get(name, 0)} -> {count}"
             for rel, row in sorted(current.items()) for name, count in sorted(row.items())
             if count > baseline["files"].get(rel, {}).get(name, 0)]
    for line in grown:
        print(line)
    print(f"{len(grown)} increases against {path}")
    return 1 if grown else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("root", type=pathlib.Path)
    parser.add_argument("--commits", type=int, default=150, help="commits of history used for churn")
    parser.add_argument("--top", type=int, default=15)
    parser.add_argument("--json", action="store_true")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--write-baseline", metavar="FILE")
    group.add_argument("--check-baseline", metavar="FILE")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    result = measure(args.root.resolve(), args.commits)
    if args.write_baseline:
        write_baseline(result, args.write_baseline)
    elif args.check_baseline:
        return check_baseline(result, args.check_baseline)
    elif args.json:
        print(json.dumps(report_data(result, args.top), indent=1))
    else:
        print_text(report_data(result, args.top))
    return 0


if __name__ == "__main__":
    sys.exit(main())
