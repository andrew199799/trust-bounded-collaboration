"""Inspect built artifacts and measure a clean, offline zero-dependency wheel first run."""
from email.parser import Parser
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import time
import zipfile


def assert_python_range(metadata: str) -> None:
    values = Parser().parsestr(metadata).get_all("Requires-Python", [])
    assert len(values) == 1, "Exactly one Requires-Python header is required"
    assert {part.strip() for part in values[0].split(",")} == {">=3.11", "<3.15"}, values[0]


def assert_zero_base_dependencies(metadata: str) -> None:
    """Ensure base `tbc` has zero unconditional runtime dependencies; only extras may declare deps."""
    reqs = Parser().parsestr(metadata).get_all("Requires-Dist", [])
    unconditional = [r for r in reqs if "; extra ==" not in r]
    assert not unconditional, f"Base package must have zero unconditional dependencies: {unconditional}"
    extras = set(Parser().parsestr(metadata).get_all("Provides-Extra", []))
    assert {"kernel", "workbench"}.issubset(extras), f"Missing expected extras: {extras}"


EXPECTED_VERSION = "1.1.0"

CURRENT_L1_EXAMPLES = (
    "tbc_integration.py",
    "approval_bound_action.py",
    "evidence_bound_transition.py",
    "scoped_blocker.py",
)
ALL_SHIPPED_EXAMPLES = (*CURRENT_L1_EXAMPLES, "kernel_four_pillars_demo.py")
METHOD_FILES = (
    "method/README.md",
    "method/GOVERNANCE_PROFILE.md",
    "method/AGENTS.md",
    "method/PROJECT_MEMORY.md",
)
SHIPPED_DOCS = (
    "docs/capability-disposition.md",
    "docs/adr-0001-v1-1-tiered-architecture.md",
)

root = Path(__file__).resolve().parents[1]
wheel, = (root / "dist").glob("*.whl")
sdist, = (root / "dist").glob("*.tar.gz")

with zipfile.ZipFile(wheel) as archive:
    names = archive.namelist()
    assert any(n == "tbc/__init__.py" for n in names)
    assert any(n == "tbc_kernel/__init__.py" for n in names)
    assert any(n == "tbc_workbench/__init__.py" for n in names)
    assert any(n == "tbc_workbench/static/index.html" for n in names)
    assert any(n == "tbc_workbench/static/app.js" for n in names)
    assert all(
        n.startswith(("tbc/", "tbc_kernel/", "tbc_workbench/")) or ".dist-info/" in n
        for n in names
    ), f"Unexpected entries in wheel: {[n for n in names if not (n.startswith(('tbc/', 'tbc_kernel/', 'tbc_workbench/')) or '.dist-info/' in n)]}"
    license_name, = [n for n in names if n.endswith("/licenses/LICENSE")]
    assert archive.read(license_name) == (root / "LICENSE").read_bytes()
    metadata_name, = [n for n in names if n.endswith("/METADATA")]
    metadata = archive.read(metadata_name).decode()
    assert_python_range(metadata)
    assert "License-Expression: MIT" in metadata
    assert_zero_base_dependencies(metadata)
    assert Parser().parsestr(metadata)["Version"] == EXPECTED_VERSION
    assert "Development Status :: 5 - Production/Stable" in Parser().parsestr(metadata).get_all("Classifier", [])

source_l1_examples = {}
with tarfile.open(sdist) as archive:
    names = archive.getnames()
    assert not any("/tbao/" in n or "/social/" in n for n in names)
    assert any(n.endswith("/src/tbc/__init__.py") for n in names)
    assert any(n.endswith("/src/tbc_kernel/__init__.py") for n in names)
    assert any(n.endswith("/src/tbc_workbench/__init__.py") for n in names)
    relative = {n.split("/", 1)[-1]: n for n in names}

    assert {n for n in relative if n.startswith("docs/")} == set(SHIPPED_DOCS)
    assert {n for n in relative if n.startswith("method/")} == set(METHOD_FILES)
    for name in ("README.md", "README.zh-CN.md", *SHIPPED_DOCS, *METHOD_FILES):
        assert archive.extractfile(relative[name]).read() == (root / name).read_bytes()
    for name, other in (("README.md", "README.zh-CN.md"), ("README.zh-CN.md", "README.md")):
        readme = archive.extractfile(relative[name]).read().decode("utf-8")
        assert "](" + other + ")" in readme
        assert "`" + EXPECTED_VERSION + "`" in readme

    expected_examples = {"examples/README.md", *("examples/" + n for n in ALL_SHIPPED_EXAMPLES)}
    assert {n for n in relative if n.startswith("examples/")} == expected_examples
    for test_name in (
        "tests/test_tbc_contract.py",
        "tests/test_tbc_demo.py",
        "tests/test_tbc_examples.py",
        "tests/test_tbc_method.py",
        "tests/test_tbc_kernel_foundation.py",
        "tests/test_tbc_kernel_workflow.py",
        "tests/test_tbc_workbench.py",
    ):
        assert test_name in relative, f"Missing shipped test: {test_name}"
    for name in CURRENT_L1_EXAMPLES:
        data = archive.extractfile(relative["examples/" + name]).read()
        assert data == (root / "examples" / name).read_bytes()
        source_l1_examples[name] = data

    metadata_name, = [n for n in names if n.split("/", 1)[-1] == "PKG-INFO"]
    source_metadata = archive.extractfile(metadata_name).read().decode()
    assert_python_range(source_metadata)
    assert Parser().parsestr(source_metadata)["Version"] == EXPECTED_VERSION

started = time.monotonic()
with tempfile.TemporaryDirectory() as temp:
    env_root = Path(temp) / "clean"
    subprocess.run([sys.executable, "-m", "venv", str(env_root)], check=True, capture_output=True)
    bindir = env_root / ("Scripts" if os.name == "nt" else "bin")
    python = bindir / ("python.exe" if os.name == "nt" else "python")
    # Clean zero-dependency offline wheel install: verifies L1 `tbc` works with ZERO third-party packages!
    subprocess.run([str(python), "-m", "pip", "install", "--no-index", "--no-deps", str(wheel)], check=True, capture_output=True)
    result = subprocess.check_output([str(python), "-I", "-m", "tbc", "demo", "repository", "--json"], cwd=temp, text=True)
    assert json.loads(result)["simulation"] is True
    command = bindir / ("tbc.exe" if os.name == "nt" else "tbc")
    assert subprocess.check_output([str(command), "demo", "repository", "--json"], cwd=temp, text=True) == result
    assert subprocess.check_output([str(command), "--version"], cwd=temp, text=True).strip() == EXPECTED_VERSION
    assert subprocess.check_output([str(python), "-I", "-m", "tbc", "--version"], cwd=temp, text=True).strip() == EXPECTED_VERSION
    probe = (
        "import importlib.metadata; import importlib.util; import tbc; "
        "assert importlib.util.find_spec('tbao') is None; "
        "assert importlib.util.find_spec('pydantic') is None; "
        "assert importlib.util.find_spec('fastapi') is None; "
        "assert importlib.metadata.version('trust-bounded-collaboration') == "
        f"tbc.__version__ == {EXPECTED_VERSION!r}"
    )
    subprocess.run([str(python), "-I", "-c", probe], cwd=temp, check=True, capture_output=True)
    for name, data in source_l1_examples.items():
        script = Path(temp) / name
        script.write_bytes(data)
        args = [str(python), "-I", str(script)]
        output = subprocess.check_output(args, cwd=temp, text=True)
        assert subprocess.check_output(args, cwd=temp, text=True) == output
        parsed = json.loads(output)
        if name == "tbc_integration.py":
            assert parsed["decision"] == "ALLOW" and parsed["executed"] is False
        else:
            assert parsed["simulation"] is True
            assert parsed["cases"]
            assert all(r["executed"] is False for r in parsed["cases"].values())

elapsed = time.monotonic() - started
assert elapsed < 600
print(
    json.dumps(
        {
            "wheel_contents": "PASS",
            "version": EXPECTED_VERSION,
            "zero_base_deps": "PASS",
            "sdist_contents": "PASS",
            "clean_install": "PASS",
            "current_l1_examples": len(CURRENT_L1_EXAMPLES),
            "first_run_seconds": round(elapsed, 3),
        }
    )
)
